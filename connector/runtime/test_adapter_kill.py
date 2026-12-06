"""Adapter safety controls cannot depend on optional runtime subscriptions."""
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock
from binding import RuntimeBinding

C='coglet:'+'1'*64
S='surface:'+'2'*64

class AdapterKillTests(unittest.TestCase):
    def binding(self,root,events=None):
        path=root/'config.json'
        path.write_text(json.dumps(dict(surface=S,runtime_uid=os.getuid(),runtime_pid=os.getpid(),
            servers=[dict(id='fixture',url='ws://127.0.0.1:1',token='fixture-only')],
            bindings=[dict(coglet=C,body='h_00000001',operations=['mc.stop'],events=events or [])])))
        path.chmod(0o600)
        b=RuntimeBinding(path,root,create=True)
        self.addCleanup(b.close)
        b.endpoint.poll=Mock()
        b.surface.event=Mock()
        return b

    def gone(self,body='h_00000001',reason='killed'):
        return dict(epoch=1,message=dict(method='body.gone',params=dict(seq=1,at=0,body=body,data=dict(reason=reason))))

    def test_kill_without_subscription_persists_and_drops_buffered_results(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);b=self.binding(root)
            b.endpoint.events=[self.gone()]
            b.endpoint.results=[dict(token='must-not-release',value={})]
            b.poll()
            self.assertTrue(b.kill_requested)
            self.assertTrue((root/'killed').is_file())
            self.assertEqual(b.surface._get('killed'),1)
            self.assertEqual(b.endpoint.results,[])
            b.surface.event.assert_not_called()

    def test_kill_precedes_earlier_private_event_in_same_poll(self):
        with tempfile.TemporaryDirectory() as tmp:
            b=self.binding(Path(tmp),['body.appeared'])
            b.endpoint.events=[dict(epoch=1,message=dict(method='body.appeared',params={'body':'h_00000001'})),self.gone()]
            b.poll()
            self.assertTrue(b.kill_requested)
            b.surface.event.assert_not_called()

    def test_foreign_malformed_or_nonkill_notification_cannot_set_latch(self):
        for msg in [self.gone('h_00000002'),self.gone(reason='removed'),self.gone(reason='not-valid')]:
            with self.subTest(msg=msg),tempfile.TemporaryDirectory() as tmp:
                b=self.binding(Path(tmp));b.endpoint.events=[msg]
                b.poll()
                self.assertFalse(b.kill_requested)
                self.assertFalse(b.surface._get('killed'))

if __name__=='__main__':unittest.main()
