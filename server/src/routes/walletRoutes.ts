import { Router } from 'express';
import { z } from 'zod';
import { UserRole } from '@prisma/client';
import { asyncHandler } from '../lib/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  getOrCreateCustomerWallet,
  redeemCustomerServePoints,
  settlePendingVisitingFeeDue,
  topupCustomerWallet,
} from '../services/walletService.js';

export const walletRouter = Router();

walletRouter.use(requireAuth, requireRole(UserRole.CUSTOMER, UserRole.B2B));

walletRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const wallet = await getOrCreateCustomerWallet(req.auth!.userId);
    res.json({
      balance: wallet.balance,
      pendingDue: wallet.pendingDue,
      servePoints: wallet.servePoints,
      transactions: wallet.transactions,
      isLive: true,
    });
  })
);

walletRouter.post(
  '/topup',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      amount: z.number().int().min(10).max(100000),
      method: z.string().trim().min(2).max(40).optional(),
    });
    const data = schema.parse(req.body);
    const result = await topupCustomerWallet({
      userId: req.auth!.userId,
      amount: data.amount,
      method: data.method,
    });
    res.json({
      balance: result.wallet.balance,
      pendingDue: result.wallet.pendingDue,
      servePoints: result.wallet.servePoints,
      dueSettled: result.dueSettled,
      transactions: result.transactions,
    });
  })
);

walletRouter.post(
  '/redeem',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      points: z.number().int().min(1).max(100000),
    });
    const data = schema.parse(req.body);
    const result = await redeemCustomerServePoints({
      userId: req.auth!.userId,
      points: data.points,
    });
    res.json({
      balance: result.wallet.balance,
      pendingDue: result.wallet.pendingDue,
      servePoints: result.wallet.servePoints,
      transactions: result.transactions,
    });
  })
);

walletRouter.post(
  '/settle-due',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      method: z.enum(['WALLET_DEMO', 'UPI_DEMO', 'CARD_DEMO', 'ONLINE_DEMO', 'CASH_DEMO']).default('UPI_DEMO'),
      bookingId: z.string().uuid().optional(),
    });
    const data = schema.parse(req.body || {});
    const result = await settlePendingVisitingFeeDue({
      userId: req.auth!.userId,
      method: data.method,
      bookingId: data.bookingId,
    });
    res.json({
      balance: result.wallet.balance,
      pendingDue: result.wallet.pendingDue,
      settledAmount: result.settledAmount,
      transactions: result.transactions,
    });
  })
);
