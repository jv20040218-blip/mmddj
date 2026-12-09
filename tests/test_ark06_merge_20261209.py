from pathlib import Path
import copy
import json
import sys
import unittest
import gzip
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'maintenance'))
from merge_ark06_20261209 import merge_card, read_png, write_png
ROOT=Path(__file__).resolve().parents[1]

class MergeTests(unittest.TestCase):
    def test_actual_merge_preserves_custom_data_and_png(self):
        plan=json.loads(gzip.decompress((ROOT/'maintenance/ark06_delta_20261209/plan.json.gz').read_bytes()))
        current,_=read_png((ROOT/'cards/ark-story-v1.9.7.png').read_bytes())
        current['data']['character_book']['entries']=copy.deepcopy(plan['old']['character_book']['entries'])
        current['data']['character_book']['entries'].append({'id':2050,'comment':'custom','content':'PRIVATE MEMORY FIXTURE','enabled':True})
        current['data']['character_book']['entries'][34]['content']='CUSTOM LOCKED PROFILE'
        current['data']['character_book']['entries'][34]['enabled']=False
        current['data']['alternate_greetings'][5]='CUSTOM OPENING'
        merged,stats=merge_card(current,plan)
        self.assertEqual(stats['added_entries'],53)
        self.assertEqual(merged['data']['extensions']['tavern_helper']['scripts'][0],current['data']['extensions']['tavern_helper']['scripts'][0])
        for item in merged['data']['extensions']['tavern_helper']['scripts'][1:]:self.assertFalse(item['enabled'])
        self.assertEqual(merged['data']['name'],current['data']['name'])
        self.assertEqual(merged['data']['character_book']['entries'][34]['content'],'CUSTOM LOCKED PROFILE')
        self.assertFalse(merged['data']['character_book']['entries'][34]['enabled'])
        self.assertEqual(merged['data']['alternate_greetings'][5],'CUSTOM OPENING')
        self.assertEqual(merge_card(merged,plan)[0],merged)
        before={e['id']:e for e in current['data']['character_book']['entries']}
        after={e['id']:e for e in merged['data']['character_book']['entries']}
        self.assertEqual(len(after),len(before)+53)
        for uid,entry in before.items():
            if uid>=1012:self.assertEqual(after[uid],entry)
        for entry in after.values():
            if '[开局]:泰拉像差' in entry['comment']:self.assertFalse(entry['enabled'])
        raw=(ROOT/'cards/ark-story-v1.9.7.png').read_bytes()
        encoded=write_png(raw,merged)
        decoded,chunks=read_png(encoded)
        self.assertEqual(decoded,merged)
        self.assertEqual([r for t,k,r in read_png(raw)[1] if k not in (b'chara',b'ccv3')],
                         [r for t,k,r in chunks if k not in (b'chara',b'ccv3')])

if __name__=='__main__':unittest.main()
