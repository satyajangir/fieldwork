// Keep earlier receipts when an extension adds a second payment to the booking.
export function recordCollection(booking, at) {
  const previous = booking.paidAmountCents || 0;
  if (booking.paidAt && previous >= booking.totalCents) return;
  if (booking.paidAt && previous > 0) {
    const receipts = booking.priorCollections || [];
    const earlier = receipts.reduce((sum, receipt) => sum + receipt.amount, 0);
    if (previous > earlier) {
      booking.priorCollections = [
        ...receipts,
        {
          at: booking.paidAt,
          amount: previous - earlier,
          paymentId: booking.razorpayPaymentId,
        },
      ];
    }
  }
  booking.paidAmountCents = booking.totalCents || 0;
  booking.paidAt = at;
}
