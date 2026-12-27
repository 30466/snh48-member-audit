import unittest
from unittest.mock import patch
from member_audit.review import apply, roots


class ReviewTest(unittest.TestCase):
    def setUp(self):
        self.nodes={k:dict(auto=t,prev=0,sig='a'*64) for k,t in [('R1',''),('F2','R1'),('O3',''),('F4','')]}
        self.batch=[1,2,3,2]
        self.data=dict(batch=self.batch,changes={'O3':dict(target='F2',prev=0,at='2025-05-06T01:02:03.000Z',note='确认')})

    def test_union_with_unmatched(self):
        result=roots(self.nodes,self.data['changes'])
        self.assertEqual(result,dict(R1='R1',F2='R1',O3='R1',F4='F4'))
        self.assertEqual(roots(self.nodes,{'F2':dict(target='F2')})['F2'],'F2')

    @patch('member_audit.review.sql')
    def test_import_and_replay(self,sql):
        self.assertEqual(apply(self.batch,self.nodes,{},self.data),1)
        self.assertIn('identity_decisions',sql.call_args.args[0])
        self.assertEqual(apply(self.batch,self.nodes,self.data['changes'],self.data),0)
        sql.assert_called_once()

    @patch('member_audit.review.sql')
    def test_stale_or_cycle(self,sql):
        with self.assertRaises(ValueError):
            apply([],self.nodes,{},self.data)
        self.nodes['O3']['prev']=5
        with self.assertRaises(ValueError):
            apply(self.batch,self.nodes,{},self.data)
        with self.assertRaises(ValueError):
            roots(self.nodes,{'R1':dict(target='F2')})
        sql.assert_not_called()
