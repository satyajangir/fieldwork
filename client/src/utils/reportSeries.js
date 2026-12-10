import { bookedDates, rentalDays } from '@fieldwork/shared/rental';

export function reportSeries(from, to, requestDays, paymentDays) {
  const length = rentalDays(from, to);
  const requests = new Map(requestDays.map((row) => [row._id, row.count]));
  const payments = new Map(paymentDays.map((row) => [row._id, row]));
  const rows = [];
  for (const [index, day] of bookedDates(from, length).entries()) {
    if (index % (length === 90 ? 7 : 1) === 0)
      rows.push({ start: day, end: day, requests: 0, collected: 0, refundBar: 0 });
    const bucket = rows.at(-1);
    bucket.end = day;
    bucket.requests += requests.get(day) || 0;
    bucket.collected += payments.get(day)?.collected || 0;
    bucket.refundBar -= payments.get(day)?.refunded || 0;
  }
  return rows.map((row) => ({
    ...row,
    collected: row.collected / 100,
    refundBar: row.refundBar / 100,
  }));
}
