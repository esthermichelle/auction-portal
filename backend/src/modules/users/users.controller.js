import * as usersService from './users.service.js';

export async function getMe(req, res) {
  const user = await usersService.getMyProfile(req.user.userId);
  res.status(200).json({ user });
}

export async function getUserById(req, res) {
  const user = await usersService.getUserById(req.validated.params.userId);
  res.status(200).json({ user });
}

export async function createAdmin(req, res) {
  const user = await usersService.createAdmin(
    req.validated.body,
    req.user.userId,
  );
  res.status(201).json({ user });
}

export async function createSeller(req, res) {
  const user = await usersService.createSeller(
    req.validated.body,
    req.user.userId,
  );
  res.status(201).json({ user });
}

export async function updateUserStatus(req, res) {
  const user = await usersService.updateUserStatus(
    {
      userId: req.validated.params.userId,
      ...req.validated.body,
    },
    req.user.userId,
  );
  res.status(200).json({ user });
}

export async function updateBidderVerification(req, res) {
  const user = await usersService.updateBidderVerification(
    {
      userId: req.validated.params.userId,
      ...req.validated.body,
    },
    req.user.userId,
  );
  res.status(200).json({ user });
}

export async function resubmitMyVerification(req, res) {
  const user = await usersService.resubmitMyVerification(
    req.user.userId,
    req.validated.body,
  );
  res.status(200).json({ user });
}

export async function listUsers(req, res) {
  const result = await usersService.listUsers(req.validated.query);
  res.status(200).json(result);
}
