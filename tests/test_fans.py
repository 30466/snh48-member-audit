import unittest
from unittest.mock import patch
from member_audit import fans

PARTS = ["""var snh48GroupMemberListPageMemberLinkInfoArray_SNH48_TEAM_A = [
{relativeMemberId : 3, absoluteMemberId : 103, memberName : 'Test', memberNameCn : '測試',
gszVersionList : ['GNZ48_2024#GNZ48_TEAM_B']}];
var snh48GroupMemberListPageMemberLinkInfoArray_GNZ48_TEAM_B = [
{relativeMemberId : 8, absoluteMemberId : 308, memberName : 'Test', extend : 'SNH48_TEAM_A_103'}];""",
"", """memberListPageGSZVersion : 'GNZ48_2024',
memberGirlGSZDTMImageFilePathName : 'image/portrait_${absoluteMemberId}.jpg',
memberGirlGSZDFAImageFilePathName : 'image/${teamCode}_${relativeMemberId}.jpg'"""]


class FanTests(unittest.TestCase):
    def test_site_alias(self):
        members, aliases, versions = fans.parse(PARTS)
        key = 'SNH48_TEAM_A_103'
        code,team = members[key][3][0]
        self.assertEqual(fans.paths(code,team,aliases[key],versions[code]),
                         {'DTM':'image/portrait_308.jpg','DFA':'image/b_8.jpg'})

    def test_never_guess(self):
        ids = [('G_TEAM_A','1','1'),('G_TEAM_A','2','2')]
        self.assertEqual(fans.paths('v','G_TEAM_A',ids,{'DTM':'image/1.jpg'}),{})
        self.assertEqual(fans.paths('v','G_TEAM_A',ids[:1],{'DTM':'image/../x.jpg'}),{})

    def test_isolated(self):
        with patch.object(fans.db,'sql',side_effect=['','1']) as sql:
            self.assertEqual(fans.stage('a'*64,PARTS),1)
            for call in sql.call_args_list:
                self.assertNotIn('member_snapshot',call.args[0])
                self.assertNotIn('member_id',call.args[0])
