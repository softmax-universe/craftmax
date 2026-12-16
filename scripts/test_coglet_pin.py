from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from coglet_pin import ROOT, validate


class PinTests(unittest.TestCase):
    def test_real_workspace(self):
        self.assertRegex(validate(), r"^[0-9a-f]{40}$")

    def test_dependency_override_is_rejected(self):
        for replacement in ('{ git = "https://example.com/coglet" }', '{ path = "../coglet" }'):
            with self.subTest(replacement=replacement), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                (root / 'Cargo.toml').write_text((ROOT / 'Cargo.toml').read_text())
                member = root / 'coglets/minecraft-helper'
                member.mkdir(parents=True)
                text = (ROOT / 'coglets/minecraft-helper/Cargo.toml').read_text()
                (member / 'Cargo.toml').write_text(text.replace('{ workspace = true }', replacement, 1))
                with patch('coglet_pin.subprocess.check_output', return_value='coglets/minecraft-helper/Cargo.toml\n'):
                    with self.assertRaises(AssertionError):
                        validate(root)

    def test_target_specific_and_renamed_dependencies_are_rejected(self):
        for section in ('dependencies', 'dev-dependencies', 'build-dependencies'):
            for name in ('coglet-types', 'renamed-types'):
                with self.subTest(section=section, name=name), tempfile.TemporaryDirectory() as tmp:
                    root = Path(tmp)
                    (root / 'Cargo.toml').write_text((ROOT / 'Cargo.toml').read_text())
                    member = root / 'coglets/minecraft-helper'
                    member.mkdir(parents=True)
                    text = (ROOT / 'coglets/minecraft-helper/Cargo.toml').read_text()
                    text += f'\n[target.\'cfg(windows)\'.{section}]\n'
                    text += f'{name} = {{ package = "coglet-types", git = "https://example.com/coglet", rev = "drift" }}\n'
                    (member / 'Cargo.toml').write_text(text)
                    with patch('coglet_pin.subprocess.check_output', return_value='coglets/minecraft-helper/Cargo.toml\n'):
                        with self.assertRaises(AssertionError):
                            validate(root)

    def test_root_patch_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            text = (ROOT / 'Cargo.toml').read_text()
            text += '\n[patch."https://github.com/softmax-universe/coglet"]\ncoglet-types = { path = "../coglet-types" }\n'
            (root / 'Cargo.toml').write_text(text)
            with self.assertRaises(AssertionError):
                validate(root)

    def test_replaced_lock_source_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'Cargo.toml').write_text((ROOT / 'Cargo.toml').read_text())
            (root / 'Cargo.lock').write_text('[[package]]\nname = "coglet-types"\nversion = "0.1.0"\n')
            with patch('coglet_pin.subprocess.check_output', return_value=''):
                with self.assertRaises(AssertionError):
                    validate(root)

    def test_central_revision_drift_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            text = (ROOT / 'Cargo.toml').read_text()
            # metadata remains unchanged, only one dependency drifts.
            index = text.index('[workspace.dependencies]')
            (root / 'Cargo.toml').write_text(text[:index] + text[index:].replace('rev = "', 'rev = "0', 1))
            with self.assertRaises(AssertionError):
                validate(root)
