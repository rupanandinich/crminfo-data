import json
from pathlib import Path
import unittest

class RegistryTests(unittest.TestCase):
    def test_registry_shape(self):
        path = Path(__file__).resolve().parents[1] / 'sources' / 'registry.json'
        data = json.loads(path.read_text(encoding='utf-8'))
        self.assertEqual(data['schema_version'], 1)
        self.assertIsInstance(data['sources'], list)
        ids = set()
        for source in data['sources']:
            self.assertTrue({'id', 'name', 'canonical_url', 'review_status'}.issubset(source))
            self.assertNotIn(source['id'], ids)
            ids.add(source['id'])
            self.assertTrue(source['canonical_url'].startswith('https://'))
            self.assertIn(source['review_status'], ('candidate', 'verified', 'suspended'))
