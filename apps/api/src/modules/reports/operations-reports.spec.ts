import { type TripGroup, addTrips, finishTrips, topReasons } from './operations-reports.service';

const group = (over: Partial<TripGroup>): TripGroup => ({
  branchId: 'b1',
  areaId: null,
  areaCode: null,
  riderStaffId: 'r1',
  status: 'DELIVERED',
  onTime: true,
  failureReason: null,
  trips: 1,
  secondsOut: 0,
  timed: 0,
  ...over,
});

describe('operations report figures (step 9.7)', () => {
  it('counts trips on time, late and failed, with the average time out in minutes', () => {
    const f = {
      trips: 0,
      delivered: 0,
      onTime: 0,
      late: 0,
      failed: 0,
      averageMinutesOut: 0,
      secondsOut: 0,
      timed: 0,
    };
    addTrips(f, group({ trips: 3, onTime: true, secondsOut: 3 * 1800, timed: 3 }));
    addTrips(f, group({ trips: 1, onTime: false, secondsOut: 3600, timed: 1 }));
    addTrips(f, group({ trips: 2, status: 'FAILED', onTime: null, failureReason: 'No answer' }));
    expect(finishTrips(f)).toEqual({
      trips: 6,
      delivered: 4,
      onTime: 3,
      late: 1,
      failed: 2,
      averageMinutesOut: 38, // (5400 + 3600) / 60 / 4 = 37.5, rounded
    });
  });

  it('groups free-text reasons without regard to case or spacing', () => {
    expect(
      topReasons([
        { reason: 'No answer', count: 2 },
        { reason: ' no  answer ', count: 1 },
        { reason: 'Wrong address', count: 1 },
        { reason: null, count: 1 },
        { reason: '   ', count: 1 },
      ]),
    ).toEqual([
      { reason: 'No answer', count: 3 },
      { reason: 'No reason given', count: 2 },
      { reason: 'Wrong address', count: 1 },
    ]);
  });

  it('keeps only the most frequent reasons', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ reason: `Reason ${i}`, count: i + 1 }));
    const top = topReasons(many, 3);
    expect(top.map((r) => r.count)).toEqual([12, 11, 10]);
  });
});
