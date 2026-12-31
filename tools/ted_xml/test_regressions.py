import unittest
import datetime as dt
from kunderadar_ted import cpv_strength, geo_match, parse_dt, match_notice, duration_months, ET, NS

class RegressionTests(unittest.TestCase):
    def test_invalid_cpv(self):
        lot={'cpv_main':['72000000'],'cpv_add':[]}
        for code in ['', 'x72', '0', '00000000', None]:
            self.assertEqual(cpv_strength([code],lot),0)
    def test_additional_threshold(self):
        lot={'lot_id':'1','cpv_main':['72000000'],'cpv_add':['33000000'],'nuts':['DK011'],'deadline_at':parse_dt('2027-01-01')}
        notice={'notice_type_list':'competition','notice_id':'n','publication_id':'p','lots':[lot],'buyers':[]}
        now=parse_dt('2026-12-03')
        self.assertIsNone(match_notice({'cpv':['33'],'nuts':['DK']},notice,now))
        self.assertIsNotNone(match_notice({'cpv':['72'],'nuts':['DK']},notice,now))
    def test_unknown_buyer(self):
        self.assertEqual(geo_match(['DK'],{'nuts':[]},[{'nuts':'DK011'},{}]),(False,'intet'))
    def test_summer_time(self):
        self.assertEqual(parse_dt('2027-07-01','12:00:00').isoformat(),'2027-07-01T12:00:00+02:00')
        self.assertEqual(parse_dt('2027-07-01','12:00:00Z').isoformat(),'2027-07-01T14:00:00+02:00')
    def test_invalid_duration(self):
        el=ET.fromstring(f'<lot xmlns:cac="{NS["cac"]}" xmlns:cbc="{NS["cbc"]}"><cac:ProcurementProject><cac:PlannedPeriod><cbc:DurationMeasure unitCode="MONTH">unknown</cbc:DurationMeasure></cac:PlannedPeriod></cac:ProcurementProject></lot>')
        self.assertIsNone(duration_months(el))
if __name__=='__main__': unittest.main()
