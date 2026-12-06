"""Local journal/authorization tests, not container or Paper acceptance."""
import asyncio
import copy
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import supervisor as host
from test_contract import config, job


class SupervisorTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.root.chmod(0o700)
        self.config = config()
        self.config['state'] = str(self.root)
        self.product = host.Product(self.config)
        self.product.job_path.parent.mkdir(parents=True, mode=0o700)
        self.journal = job()
        self.product.initial = copy.deepcopy(self.journal)
        host.write_new(self.product.job_path, self.journal)
        self.product.healthy = lambda: True  # UNIT test only, never fixture authority
        self.message = {'params': {'data': self.journal['actions'][0]['wire']}}

    def replace(self):
        self.product.job_path.unlink()
        host.write_new(self.product.job_path, self.journal)

    def test_exact_prepared_mapping_is_single_use(self):
        self.product.authorize(self.message)
        with self.assertRaises(host.ContractError):
            self.product.authorize(self.message)

    def test_dispatched_history_cannot_be_rewritten_removed_or_reordered(self):
        self.product.authorize(self.message)
        original = copy.deepcopy(self.journal)
        for mutation in ('args', 'logical', 'remove', 'reorder'):
            self.journal = copy.deepcopy(original)
            second = copy.deepcopy(self.journal['actions'][0])
            second['logicalId'] = 'next'
            second['wire']['action']['id'] = 'b' * 32
            second['wire']['action']['correlation_id'] = 'b' * 32
            self.journal['actions'].append(second)
            if mutation == 'args':
                self.journal['actions'][0]['wire']['action']['args'] = {'x': 2}
            elif mutation == 'logical':
                self.journal['actions'][0]['logicalId'] = 'changed'
            elif mutation == 'remove':
                self.journal['actions'].pop(0)
            else:
                self.journal['actions'].reverse()
            self.replace()
            with self.assertRaises(host.ContractError):
                self.product.authorize({'params': {'data': second['wire']}})

    def test_no_mapping_or_modified_args_cannot_dispatch(self):
        changed = copy.deepcopy(self.message)
        changed['params']['data']['action']['args'] = {'x': 2}
        with self.assertRaises(host.ContractError):
            self.product.authorize(changed)
        self.journal['actions'] = []
        self.replace()
        with self.assertRaises(host.ContractError):
            self.product.authorize(self.message)

    def test_goal_and_authorization_and_audit_cannot_be_rebound(self):
        for field in ['goal', 'authorization', 'audit']:
            original = copy.deepcopy(self.journal)
            if field == 'goal':
                self.journal['job']['id'] = 'rebound'
                self.journal['goalHash'] = host.digest(self.journal['job'])
            elif field == 'authorization':
                self.journal['authorization']['session'] = 'f' * 32
            else:
                self.journal['audit']['configHash'] = 'f' * 64
            self.replace()
            with self.assertRaises(host.ContractError):
                self.product.authorize(self.message)
            self.journal = original

    def test_unready_never_authorizes_prepared_action(self):
        self.product.healthy = lambda: False
        with self.assertRaises(host.ContractError):
            self.product.authorize(self.message)
        self.assertFalse(self.product.sent)

    def test_real_atomic_close_marks_unsettled_uncertain_without_changing_envelope(self):
        before = copy.deepcopy(self.journal['actions'][0]['wire'])
        asyncio.run(self.product.close())
        after = host.read_job(self.product.job_path)
        self.assertEqual(after['status'], 'uncertain')
        self.assertEqual(after['actions'][0]['status'], 'uncertain')
        self.assertIsNone(after['actions'][0]['outcome'])
        self.assertEqual(after['actions'][0]['wire'], before)

    def test_existing_job_refuses_before_any_backend_or_binding_process(self):
        self.product.initial = None
        with patch.object(host.asyncio, 'create_subprocess_exec', side_effect=AssertionError('must not launch')):
            with self.assertRaises(host.ContractError) as caught:
                asyncio.run(self.product.run())
        self.assertEqual(caught.exception.code, 'RESUME_AUTHORITY_UNAVAILABLE')
        asyncio.run(self.product.close())

    def test_corrupt_or_nonprivate_journal_does_not_become_new_instruction(self):
        self.product.job_path.write_text('{"schemaVersion":1,"schemaVersion":1}')
        with self.assertRaises(host.ContractError):
            self.product.authorize(self.message)
        self.product.job_path.chmod(0o644)
        with self.assertRaises(ValueError):
            self.product.authorize(self.message)

    def test_exclusive_new_write_refuses_existing_or_symlink(self):
        with self.assertRaises(FileExistsError):
            host.write_new(self.product.job_path, self.journal)
        link = self.root / 'link'
        link.symlink_to(self.product.job_path)
        with self.assertRaises(FileExistsError):
            host.write_new(link, self.journal)

    def test_no_process_or_grant_means_unready(self):
        product = host.Product(self.config)
        self.assertFalse(product.healthy())


if __name__ == '__main__':
    unittest.main()
