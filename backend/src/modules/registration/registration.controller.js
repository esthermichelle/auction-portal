import { registerForSession } from '../../services/registration.service.js';

export function createRegistrationController(checkEligibility) {
  return async function register(req, res) {
    const bidderId = req.user.userId;
    const sessionId = req.validated.params.id;

    const result = await registerForSession(
      bidderId,
      sessionId,
      checkEligibility,
    );

    res.status(201).json(result);
  };
}
