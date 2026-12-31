# Million — development preview

Run a local static server from this folder:

```sh
python -m http.server 4173 --bind 127.0.0.1
```

Open http://127.0.0.1:4173. The owner account pages are connected to the separate `million-development` Supabase project. The browser configuration contains only a publishable key; never add service-role or secret keys to the frontend or Git.

## Owner account testing

Choose **Owner sign in** and create an account with a test email and password. Email confirmation is disabled for new registrations in the development project, so new users can proceed directly to their profile. Usernames are reserved when the profile is saved. This development environment is not ready for real personal information.

The development project's email confirmation setting applies to every email registration in that project. Email addresses are not verified, and confirmation should be enabled before production. Previously registered unconfirmed accounts may still need separate attention. Signed-in owners can register a lot and see it on their account page. The registration and consent are saved privately for admin review before verification. Use sample information only; verification is in development.

## Database

The development database contains an `owner_profiles` table protected by row-level security. `backend/owner_profiles.sql` documents the schema currently applied to development (migration `20261230092142`). It is a reference, not an automatically deployable migration. Before deployment to another environment, create and verify a migration using the Supabase CLI and check the GitHub integration's production deployment settings. Production remains untouched by these backend changes.

## Admin workspace

Open `http://127.0.0.1:4173/sdfjkl` directly to sign in. The route is intentionally unlisted, but knowing it does not grant access. Admins need a Supabase account and an entry in the protected `admin_memberships` table; ordinary accounts cannot grant themselves access. Admin and owner sessions are kept separate. Admins can inspect registrations immediately, prepare the public version, and request information. Separate moderator accounts and assignments are not implemented; admins currently perform that work.

Owners can respond to a request for information, send their registration for review, inspect the approved public preview, and choose whether to publish. For development testing, publishing is permitted without document verification. Admin approval of a complete verification checklist grants the Verified badge independently of publication. Unpublishing requires another review before the lot can be published again. Public listings are stored separately with only the selected fields; contact details, map pins and disputes are excluded from selectable fields. Moderators should avoid including private details in the manually written title or description.

After registration, owners can upload photos and documents together from the lot card. JPG, PNG, WebP and PDF files up to 10 MB are supported, with a maximum of 100 files per lot. The private `lot-private` storage bucket keeps originals accessible only to the owner and admins. Admins tag files as Documents, Scenic views, or Others; only images tagged Scenic views or Others can be selected for the public preview. Saving a changed photo selection resets any previous approval. The owner sees the selected photos before publishing. Photos can contain embedded location or other metadata; metadata is not removed. File deletion and malware scanning are not yet implemented.

Only selected photos on a published listing are served through the development `public-lot-photo` Edge Function. Unpublishing removes their public references, although copies already downloaded cannot be recalled. The function source is `backend/functions/public-lot-photo/index.ts`. Private documents are never made public by this workflow.

`backend/admin_memberships.sql`, `backend/lot_registrations.sql`, `backend/listing_workflow.sql`, `backend/lot_media.sql`, and `backend/lot_media_validation.sql` document the development schema; create and review CLI migrations before applying them elsewhere. Provision admin memberships only through a trusted administrative channel.

The intended workflow is registration (including verification), moderator review, then publication by the owner after approval. Public listing fields must be kept separate from private owner submissions and documents. Test authorization before storing real data.

Moderators may select one approved public photo as the cover. The owner sees the cover in the publication preview; it appears on Explore Lots after publication. Explore filters use published details where available, and clearly labeled example values where data has not been published. Existing listings with no selected cover use their first public photo, or a placeholder. Apply `backend/lot_cover_photo.sql` after the media schema in a new environment.

## Verification and case assignments

Open a lot's verification checklist from My lots. Owners upload a private JPG, PNG, WebP, or PDF (up to 10 MB) for each of the seven checklist items; the title is required only if the owner selected “title”. Uploads are kept in the private `verification-private` bucket, separately from public listing photos. The checklist automatically becomes ready for admin review once all required documents are registered. After a request for information, owners may replace files or resubmit the completed checklist. A verified checklist is locked until an admin revokes verification and provides a note.

Admins can download the evidence, request information, classify the land and approve or revoke verification. Admin approval immediately updates the badge on an already-public listing, and verification granted before publication is included when the owner later publishes. Admins can assign cases to existing admins and filter by assignment, publication stage, verification and classification; separate moderator accounts and assignment-based access restrictions are not implemented. Verified means an admin reviewed the submitted checklist; it is not a legal determination or a guarantee of ownership or permitted use.

`backend/verification_workflow.sql`, `backend/verification_revision.sql`, and `backend/verification_resubmit.sql` document the development migrations in that order. Review and create proper CLI migrations before applying them elsewhere. Document files are not malware-scanned, and photographs can contain embedded location metadata. The development system is for sample data, not real identity or land records.

## Deleting a lot

Owners can permanently delete their own lot from My lots after a warning. Deletion first hides any public listing and marks the lot as being deleted, then removes its objects from both private storage buckets through the Storage API. The database record and associated reviews, media metadata, verification progress and badge are removed only after storage reports no remaining objects. If cleanup is interrupted, the owner can retry from the lot card. While cleanup is in progress the lot cannot be edited, published or receive more uploads. New signed upload URLs are disabled for these buckets to prevent delayed uploads; if signed upload URLs were issued before this change, review their expiry or revocation before relying on permanent deletion in another environment. Already downloaded copies and backups are outside this workflow.

`backend/lot_deletion.sql` documents the deletion migration applied to the development project. Review and create a CLI migration before applying it elsewhere.
