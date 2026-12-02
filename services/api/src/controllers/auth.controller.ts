import { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { getOrCreateUser, verifyWalletSignature, issueJWT } from '../services/auth.service';
import { isWalletAddress } from '../lib/validation';

export async function getNonce(req: Request, res: Response): Promise<void> {
  const wallet = req.query.wallet as string;

  if (!wallet) {
    res.status(400).json({ error: 'wallet query parameter is required' });
    return;
  }

  // Without this, any string would get a user row
  if (!isWalletAddress(wallet)) {
    res.status(400).json({ error: 'wallet must be a valid wallet address' });
    return;
  }

  try {
    const nonce = await getOrCreateUser(wallet);
    res.json({ nonce });
  } catch (err) {
    res.status(500).json({ error: 'Failed to generate nonce' });
  }
}

export async function verifySignature(req: Request, res: Response): Promise<void> {
  const { wallet, signature } = req.body;

  if (!wallet || !signature) {
    res.status(400).json({ error: 'wallet and signature are required' });
    return;
  }

  if (!isWalletAddress(wallet) || typeof signature !== 'string') {
    res.status(400).json({ error: 'wallet must be a valid wallet address and signature must be a string' });
    return;
  }

  try {
    const user = await verifyWalletSignature(wallet, signature);

    if (!user) {
      res.status(401).json({ error: 'Invalid signature' });
      return;
    }

    const token = issueJWT(user.wallet_address, user.role);

    // The cookie ends with the token (JWT_EXPIRES_IN, 1 hour by default), so the browser and the
    // API agree on when the sign-in ends (#478)
    const { exp } = jwt.decode(token) as { exp: number };
    res.cookie('token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: exp * 1000 - Date.now(),
    });

    // profile_complete: false tells the frontend to show the email step of account creation
    res.json(user);
  } catch (err) {
    res.status(500).json({ error: 'Authentication failed' });
  }
}

export function logout(req: Request, res: Response): void {
  res.clearCookie('token');
  res.json({ message: 'Logged out successfully' });
}
