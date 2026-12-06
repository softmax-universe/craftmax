import io
import json
from pathlib import Path
import tarfile
import tempfile
import unittest
from image_secrets import scan_image


def tar(entries):
    out = io.BytesIO()
    with tarfile.open(fileobj=out, mode='w') as archive:
        for name, data in entries.items():
            info = tarfile.TarInfo(name)
            info.size = len(data)
            archive.addfile(info, io.BytesIO(data))
    return out.getvalue()


class ImageSecrets(unittest.TestCase):
    def check(self, layers, config=b'{}', canaries=()):
        with tempfile.TemporaryDirectory() as directory:
            entries = {f'{i}/layer.tar': tar(layer) for i, layer in enumerate(layers)}
            entries['config.json'] = config
            entries['manifest.json'] = json.dumps([dict(Config='config.json', Layers=list(entries)[:-1])]).encode()
            path = Path(directory) / 'image.tar'
            path.write_bytes(tar(entries))
            return scan_image(path, canaries)

    def test_clean_all_layers_and_config(self):
        self.assertEqual(self.check([{'one': b'clean'}, {'two': b'clean'}]), dict(layers=2, files=2, configs=1, leaks=0))

    def test_deleted_lower_layer_canary_still_rejected(self):
        with self.assertRaises(ValueError):
            self.check([{'secret': b'x'*65530 + b'canary-only-73'}, {'.wh.secret': b''}], canaries=[b'canary-only-73'])

    def test_config_history_leak(self):
        with self.assertRaises(ValueError):
            self.check([{'ok': b'ok'}], config=b'{"history":"canary-only-73"}', canaries=[b'canary-only-73'])

    def test_private_filename(self):
        with self.assertRaises(ValueError):
            self.check([{'state/adapter.token': b'random opaque value'}])

    def test_generic_secret(self):
        with self.assertRaises(ValueError):
            self.check([{'bad': b'ghp_' + b'A'*40}])


if __name__ == '__main__':
    unittest.main()
