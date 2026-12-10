import { z } from 'zod';
import { BlockedWord, Booking, Equipment, Review } from '../models/index.js';
import { recordAuditLog } from '../services/audit.js';
import { checkProfanity, normalizeWord } from '../services/profanity.js';
import { id } from '../validation/schemas.js';

const reviewInput = z
  .object({
    rating: z.coerce.number().int().min(1).max(5),
    comment: z.string().trim().max(500).optional().default(''),
  })
  .strict();

const adminReviewQuery = z
  .object({
    page: z.coerce.number().int().min(1).max(10000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(12),
    status: z.enum(['published', 'hidden']).optional(),
    rating: z.coerce.number().int().min(1).max(5).optional(),
    q: z.string().trim().max(120).optional().default(''),
    sort: z.enum(['newest', 'oldest']).optional().default('newest'),
  })
  .strict();

const moderateReviewInput = z
  .object({
    status: z.enum(['published', 'hidden']),
    moderationNote: z.string().trim().max(300).optional().default(''),
  })
  .strict();

const blockedWordInput = z
  .object({
    word: z.string().trim().min(1).max(80),
    language: z.enum(['en', 'hi', 'hinglish', 'other']).optional().default('other'),
  })
  .strict();

async function syncEquipmentRating(equipmentId) {
  const [summary] = await Review.aggregate([
    { $match: { equipment: equipmentId, status: 'published' } },
    {
      $group: {
        _id: null,
        avg: { $avg: '$rating' },
        count: { $sum: 1 },
      },
    },
  ]);
  await Equipment.updateOne(
    { _id: equipmentId },
    {
      $set: {
        ratingAverage: summary ? Math.round(summary.avg * 10) / 10 : 0,
        ratingCount: summary ? summary.count : 0,
      },
    }
  );
}

export async function listEquipmentReviews(req, res) {
  const equipmentId = id.parse(req.params.id);
  const equipment = await Equipment.findById(equipmentId)
    .select('ratingAverage ratingCount')
    .lean();
  if (!equipment) {
    return res.status(404).json({ error: 'Equipment not found.' });
  }
  const items = await Review.find({ equipment: equipmentId, status: 'published' })
    .sort({ createdAt: -1 })
    .limit(50)
    .select('authorName rating comment createdAt editedAt')
    .lean();

  return res.json({
    averageRating: equipment.ratingAverage || 0,
    totalReviews: equipment.ratingCount || 0,
    items,
  });
}

export async function upsertCustomerReview(req, res) {
  const bookingId = id.parse(req.params.id);
  const { rating, comment } = reviewInput.parse(req.body);

  const profanity = await checkProfanity(comment);
  if (profanity.blocked) {
    return res.status(400).json({
      error:
        'Your review contains restricted language. Please remove inappropriate words and try again.',
    });
  }

  const booking = await Booking.findOne({
    _id: bookingId,
    customerId: req.session.customerId,
  }).lean();
  if (!booking) {
    return res.status(404).json({ error: 'Booking not found.' });
  }
  if (booking.status !== 'Completed') {
    return res.status(409).json({ error: 'Only completed rentals can be reviewed.' });
  }

  let review = await Review.findOne({ booking: booking._id });
  const isEdit = Boolean(review);
  if (review) {
    review.rating = rating;
    review.comment = comment;
    review.editedAt = new Date();
    await review.save();
  } else {
    review = await Review.create({
      equipment: booking.equipment,
      booking: booking._id,
      customer: req.session.customerId,
      authorName: booking.name || 'Customer',
      rating,
      comment,
      status: 'published',
    });
  }

  await syncEquipmentRating(booking.equipment);

  return res.status(isEdit ? 200 : 201).json({
    review: {
      _id: review._id,
      rating: review.rating,
      comment: review.comment,
      createdAt: review.createdAt,
      editedAt: review.editedAt || null,
    },
  });
}

export async function listAdminReviews(req, res) {
  const { page, limit, status, rating, q, sort } = adminReviewQuery.parse(req.query);
  const filter = {};
  if (status) filter.status = status;
  if (rating) filter.rating = rating;
  if (q) {
    const literal = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { authorName: { $regex: literal, $options: 'i' } },
      { comment: { $regex: literal, $options: 'i' } },
    ];
  }

  const sortSpec =
    sort === 'oldest' ? { createdAt: 1, _id: 1 } : { createdAt: -1, _id: -1 };

  const [items, total] = await Promise.all([
    Review.find(filter)
      .populate('equipment', 'name slug')
      .select('-__v')
      .sort(sortSpec)
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Review.countDocuments(filter),
  ]);

  return res.json({ items, total, page });
}

export async function moderateReview(req, res) {
  const reviewId = id.parse(req.params.id);
  const { status, moderationNote } = moderateReviewInput.parse(req.body);

  const review = await Review.findById(reviewId);
  if (!review) {
    return res.status(404).json({ error: 'Review not found.' });
  }

  const previousStatus = review.status || 'published';
  review.status = status;
  review.moderationNote = moderationNote;
  review.moderatedBy = req.user?.email || 'admin';
  review.moderatedAt = new Date();
  await review.save();

  await syncEquipmentRating(review.equipment);

  await recordAuditLog({
    actor: req.user?.email || 'admin',
    action: 'review.moderated',
    entityType: 'review',
    entityId: review._id,
    summary: `Review by ${review.authorName} ${previousStatus} → ${status}`,
    details: { status, moderationNote },
  });

  return res.json({
    review: {
      _id: review._id,
      status: review.status,
      moderationNote: review.moderationNote,
      moderatedBy: review.moderatedBy,
      moderatedAt: review.moderatedAt,
    },
  });
}

export async function deleteAdminReview(req, res) {
  const reviewId = id.parse(req.params.id);
  const review = await Review.findByIdAndDelete(reviewId).lean();
  if (!review) {
    return res.status(404).json({ error: 'Review not found.' });
  }

  await syncEquipmentRating(review.equipment);

  await recordAuditLog({
    actor: req.user?.email || 'admin',
    action: 'review.deleted',
    entityType: 'review',
    entityId: review._id,
    summary: `Deleted ${review.rating}★ review by ${review.authorName}`,
  });

  return res.json({ ok: true });
}

export async function listBlockedWords(req, res) {
  const items = await BlockedWord.find()
    .sort({ createdAt: -1 })
    .select('word language addedBy createdAt')
    .lean();
  return res.json({ items });
}

export async function addBlockedWord(req, res) {
  const { word, language } = blockedWordInput.parse(req.body);
  const normalized = normalizeWord(word);
  if (!normalized) {
    return res.status(400).json({ error: 'Enter a valid word.' });
  }

  const existing = await BlockedWord.findOne({ normalized }).lean();
  if (existing) {
    return res.status(409).json({ error: 'This word is already in the blocklist.' });
  }

  const created = await BlockedWord.create({
    word: word.trim(),
    normalized,
    language,
    addedBy: req.user?.email || 'admin',
  });

  await recordAuditLog({
    actor: req.user?.email || 'admin',
    action: 'blocked_word.added',
    entityType: 'blocked_word',
    entityId: created._id,
    summary: `Added blocked word (${language})`,
  });

  return res.status(201).json({
    item: {
      _id: created._id,
      word: created.word,
      language: created.language,
      addedBy: created.addedBy,
      createdAt: created.createdAt,
    },
  });
}

export async function deleteBlockedWord(req, res) {
  const wordId = id.parse(req.params.id);
  const removed = await BlockedWord.findByIdAndDelete(wordId).lean();
  if (!removed) {
    return res.status(404).json({ error: 'Blocked word not found.' });
  }

  await recordAuditLog({
    actor: req.user?.email || 'admin',
    action: 'blocked_word.deleted',
    entityType: 'blocked_word',
    entityId: removed._id,
    summary: `Removed blocked word (${removed.language})`,
  });

  return res.json({ ok: true });
}
