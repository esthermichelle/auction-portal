import * as releasePassesService from './release-passes.service.js';

export async function issueReleasePass(req, res) {
  const releasePass = await releasePassesService.issueReleasePass(
    req.user.userId,
    req.validated.params.listingId,
  );
  res.status(201).json({ releasePass });
}

export async function getListingReleasePass(req, res) {
  const releasePass = await releasePassesService.getReleasePassByListing(
    req.user,
    req.validated.params.listingId,
  );
  res.status(200).json({ releasePass });
}

export async function getMyReleasePasses(req, res) {
  const result = await releasePassesService.listMyReleasePasses(
    req.user.userId,
    req.validated.query,
  );
  res.status(200).json(result);
}

export async function verifyReleasePass(req, res) {
  const releasePass = await releasePassesService.verifyReleasePassCode(
    req.user,
    req.validated.params.code,
  );
  res.status(200).json({ releasePass });
}

export async function getListingReleasePassPdf(req, res) {
  const { pdf, fileName } = await releasePassesService.getReleasePassPdf(
    req.user,
    req.validated.params.listingId,
    req.app.locals.pdfRenderer,
  );
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="${fileName}"`,
    'Cache-Control': 'no-store',
  });
  res.status(200).send(pdf);
}
