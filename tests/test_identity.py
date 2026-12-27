import unittest
from member_audit.identity import resolve


class IdentityTests(unittest.TestCase):
    def match(self, raw, *records):
        return list(resolve(raw, records, lambda s: s.replace('譚', '谭')))

    def test_names_and_historical_ids(self):
        raw = {1: ('吴亚', '11'), 2: ('吴亚','22'), 3: ('谭', '33')}
        rows = self.match(raw, ('fan','44','呉 亜',{'44','22'}),
                          ('official','11','吴亚',{'11'}), ('fan','33','譚',{'33'}))
        self.assertEqual([r[2] for r in rows], [2,1,3])

    def test_disagreement_blocks_both(self):
        rows = self.match({1: ('甲','1'), 2: ('乙','2')},
                          ('fan','1','乙',{'1'}), ('official','1','甲',{'1'}))
        self.assertEqual([r[3] for r in rows], ['review','review'])

    def test_no_name_only_or_ambiguous_assignment(self):
        rows = self.match({1: ('甲',''),2: ('乙','2'),3: ('乙','2')},
                          ('fan','1','甲',{'1'}), ('fan','2','乙',{'2'}), ('fan','3','丙',{'3'}))
        self.assertEqual([r[3] for r in rows], ['review','review','missing'])
        self.assertTrue(all(r[2] is None for r in rows))
