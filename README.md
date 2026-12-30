# Million — frontend concept preview

A dependency-free, mobile-friendly pitch prototype for a land partnership service. Open `index.html` in a browser, or run a static server in this folder:

```sh
python -m http.server 8000
```

Then visit http://localhost:8000. On a phone on the same Wi-Fi, use the computer's LAN IP instead of `localhost` and allow the server through the firewall if needed.

The five sample lots, their locations, features, verification badges, checks, and review dates are **fictional**. No actual checks have been performed. Browse the listings with geographic and other filters; each example opens its own showcase page. Filters, sorting, listing details, and the process walkthrough work locally. The contact button opens an email draft without a recipient; add an agreed contact address in `index.html` before pitching. No data is collected or sent by this prototype.

This is a frontend concept, not the production Next.js/TypeScript/Tailwind/Supabase application described in the specifications. It does not implement accounts, owner submissions, reviews, approval, publishing, lead collection, storage, or access control. Before handling real data, implement those systems and verify privacy, owner consent, access controls, publishing rules, and legal review. Do not insert private owner or property details into this static site.

## Owner intake preview

Use **List your land** to open `create-listing.html`. Complete the form with sample details and continue to `get-verified.html` to preview the document checklist. The form does not transmit or save inputs, upload files, record consent, create a listing, or perform verification. A complete privacy notice and a secure backend are needed before accepting real submissions.

## Suggested next steps

1. Validate the concept and name with owners and partners.
2. Migrate the approved design to Next.js, TypeScript, and Tailwind.
3. Build the private owner submission and admin review workflow with Supabase.
4. Publish only reviewed listings after owner approval, through a separate public data model.
5. Test access controls, image metadata removal, unpublishing, and public data exposure before using real records.
