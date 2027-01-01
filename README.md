# TobiasfitnessWebsite

This project was generated using [Angular CLI](https://github.com/angular/angular-cli) version 21.2.2.

## Development server

**Warning:** `npm start`/`ng serve` connects to the real Firebase project. Do not use
real customer data while testing the unfinished booking and contract implementation; it is
not ready for production.

### Isolated local Firebase test

The emulator configuration uses the synthetic project `demo-tbfitness`, separate local Auth,
Firestore and Storage, and local Functions. It starts with an empty database; data disappears
when the emulators stop. Use fictitious accounts and data only. Application test emails are
**not sent**: they are saved in the emulator's `emulator-mail` Firestore collection, visible in
the Emulator UI. The collection can contain message contents, so do not enter sensitive information.

Install Java 21 and the Firebase CLI, and install the project dependencies. The startup script
creates `functions\.secret.local` if it is missing, containing this dummy value (never add a
real API key):

```text
MAILGUN_API_KEY=local-placeholder-not-a-real-key
```

In the project directory, start the emulators in one PowerShell terminal:

```powershell
npm run emulators
```

Wait until all emulators are ready. In a second terminal, create one fictitious service and
start the emulator frontend:

```powershell
npm run emulators:seed
npm run start:func
```

Open `http://localhost:4200/` for the site and `http://127.0.0.1:4000/` for the Emulator
UI. Create a fictitious account in the site; it exists only in local Auth. Restarting the
emulators clears it and the test service, so run the seed command again after a restart.
Stop each terminal with Ctrl+C. Changes to Functions require rebuilding and restarting the
emulators. Do not use the Functions-only scripts for this workflow: the backend requires
all three supporting emulators and the demo project.

Firebase Auth verification emails are also not sent to an inbox. To find the local verification
link generated when a fictitious account signs up, run this in another PowerShell terminal while
the emulators are running:

```powershell
(Invoke-RestMethod 'http://127.0.0.1:9099/emulator/v1/projects/demo-tbfitness/oobCodes').oobCodes |
  Where-Object { $_.requestType -eq 'VERIFY_EMAIL' } |
  Format-List email, oobLink
```

Open the link corresponding to the test account and confirm the email address. These links only
verify accounts in the local Auth emulator and should not be shared. After confirmation, return
to the website and try signing again.

With the emulators running, `npm run emulators:test` checks local mail, emulator isolation,
booking with and without a description, and reservation ownership and concurrent conflicts.
It also checks access to guardian invitations and the contract source snapshot.
To run the pending-program booking, review and replacement integration tests, stop any other
Firebase emulator session and run `npm run test:booking-program`. This command builds Functions
and starts isolated Auth, Firestore and Storage emulators on ports 19099, 18080 and 19199, then shuts them down.
It uses the `demo-tbfitness` project and fictitious data only; it does not connect to production.
On a freshly started empty emulator only, `node functions\test\emulator-contract-draft.test.cjs`
tests template immutability and disabled signing. It creates and removes the draft template;
do not run it alongside other users or tests.

A program booking creates its pending program, price draft and contract draft together.
The first booking must fall within the selected program period. In **Forløb og aftaler**,
an administrator can review the contract, change the start date, duration, weekly frequency
and individual discount, and approve the current draft. Changing a draft creates a new version
that must be approved again before the customer can sign or invite a guardian in the local test.
The overview covers pending customer programs; activation and completed-program management are
not implemented. A single 60-minute session costs 500 kr. and does not create a program or contract.
Booking opens two Danish calendar days ahead, independently of the current time of day;
all configured, available time slots on that date may be selected.
Replacing a cancelled first booking with an eligible existing booking creates a new contract
draft when the previous draft is available. The booking still requires review and the new draft
requires approval. Older programs without a contract draft cannot create one through the admin
overview.

The local `npm run emulators` workflow enables explicitly marked adult and guardian test paths.
It writes explicitly marked test records to the local emulator project, archives PDFs
in the Storage emulator, and never activates the customer program. Health-consent choices are
recorded as test-only; image/video consent remains unavailable. Production signing remains blocked.
If test PDF generation or storage fails, the customer can retry with the saved name and consent
choice; the original test signature is reused. Reloading the contract displays the saved attempt.
The test PDF records the health-consent choice made at signing and states that image/video
consent was not collected. A later revocation does not change the archived PDF; the current
consent status appears separately in the consent overview.
Concurrent attempts upload separate test PDFs, and the transaction selects one as the archive.
Interrupted or concurrent attempts can leave unused test PDFs in the local emulator until it is
cleared; they never activate the program.

For a fictitious customer under 18, the contract page can create a local guardian invitation
with the guardian's contact details, relationship and proposed payer. The invitation is saved
in `emulator-mail`; open its link while signed in to the invited guardian's separate, verified
local account. A new local program booking for a minor starts as `awaiting_guardian`; older
confirmed test bookings change to that status when an invitation is created. The guardian must
explicitly confirm authority and acceptance. A new invitation invalidates the previous link.
The guardian's test signature rechecks the linked program, booking, contract and local scheduling
conflicts, but leaves both booking and program pending. It is not a legal signature and does not
collect health consent. The archived test PDF records the guardian's test signature, relationship,
declared authority and payer, and explicitly states that health and image/video consent were not
collected. If PDF generation or storage fails, the customer can retry from the contract page
without recording another signature; existing guardian test signatures can also be archived there.
Archived guardian test PDFs remain available from the customer's contract history after a draft
is replaced. A saved guardian test signature can still be archived after its draft is replaced.
After the guardian has signed, the minor and guardian can make independent, explicit test choices
about health consent. The customer uses the contract page; the guardian uses **Mine værgetestvalg**
on their own account page. Each account can change or revoke only its own choice. Revocation of a
previously granted choice remains available after the invitation expires or the draft is replaced;
new choices require the current signed test draft. The separate histories contain no health data.
The customer and admin see both statuses without an overall validity assessment. These choices do
not modify the archived PDF, confirm the booking or activate the program, and do not determine
who can legally consent. Use fictitious data only; never enter actual health information.
Google Calendar and final booking confirmation are not implemented by this test. Do not use the flow for real bookings.
Test signatures cannot be promoted to production.
For a signed test contract, customer and admin program views show when test health consent was
declined, revoked, or cannot be verified. After discussing the test case, an administrator can
record whether the program can proceed without recording health information. Assessments are
test-only, retain their history, do not change consent and never activate the program. Do not
enter real health information or use the test outcome as a real safety determination.
The Firestore emulator can close a transaction during concurrent schedule changes. The demo
environment retries that specific error if it occurs in the transaction callback; commit failures
and production transactions are never retried by this emulator-specific handling. A retry limit
still applies, so contention can be reported as an error.
If sending a booking notification fails, the booking remains saved and the customer is warned.
The startup script also detects a Java runtime placed under `.firebase\local-java` if Java is
not installed system-wide.

The emulator setup does not validate the booking, contract, pricing or security rules for
production. Some pages may use external assets; only use fictitious data. The updated booking
endpoint requires a matching reservation; any eventual release must coordinate the frontend,
Functions and Firestore indexes. These changes have not been deployed.

Customer rescheduling checks the same selectable dates and periods as a new booking, and
rejects unchanged, already started or past appointments. Customers confirm the original time,
new time and fee before submitting. The backend rejects a change if the original time has
changed since the preview. Fee calculation and calendar synchronization remain incomplete;
do not use this flow for real bookings. Deploy the frontend and Functions together because
rescheduling requires the confirmed original time.
The calendar marks dates with no available times using the last loaded schedule, excluding
blocked periods, bookings and active reservations. Customers can refresh the schedule; the
server checks the selected time again when submitting.
After rescheduling, a confirmation email is sent to the customer's current Firebase Auth
email address. If it cannot be sent, the saved change is retained and the customer is warned.
Cancellation and rescheduling less than 24 hours before the appointment are temporarily
unavailable online: the current booking price is not a trusted agreed hourly price. Customers
must contact TBFitness instead. The backend checks this again when the change is submitted.
Manual fee and payment management is available to administrators in the demo environment.
Fees can be registered, waived or attached to a monthly payment. Waivers and fee/payment
changes record the administrator identity and timestamp. Customer fee and payment overviews
are read-only. The demo's mutation endpoints require the local Auth and Firestore emulators
and the `demo-tbfitness` project; outside that environment existing records are read-only.
This does not implement online payment or connect fees to accepted customer programs.

The admin menu's **Pristilbud** saves customer-specific draft quotes for 1–12 months and 1–4
weekly sessions, including an optional individual percentage discount. The base price is
500 kr. per hour and four weeks per month; the length discount increases by 5 percentage
points for each month after the first, up to 30%. The individual discount is applied after
the length discount. Prices are calculated on the server in øre; the hourly rate is rounded
to the nearest øre and any monthly division remainder is assigned to the last month.
Booking shows the same standard-price estimate for services other than special meetings and
stores a server-calculated estimate. Booking still only reserves the first appointment; it
does not create an agreement or activate a training program. Quotes and estimates are not
accepted contracts, payment records or trusted fee prices. Automatic fees and changes less
than 24 hours before a booking remain unavailable. The existing manual fee screen uses
exercise-program IDs, not agreement IDs, and must not be used for real charges. Existing
draft quotes retain their original prices.
In **Pristilbud**, an administrator can link a draft quote to the customer's matching first
booking and create a pending customer program. Its proposed price snapshot is stored separately
from exercise programs. The quote and booking can only be linked once; retrying the same
request returns the existing program. No agreement is accepted, program activated, credit
reserved or payment created by this step. Manual fee/payment management still uses exercise
programs and remains a demo until it is migrated to signed customer programs. Changes or
cancellation of the linked first booking leave the program pending and require admin review.
Customers can view their own pending programs on the account page, with links to the first
booking and any contract draft. This overview does not show individual draft prices; prices
remain proposed and are not accepted agreements. It warns if the first booking is cancelled
or no longer confirmed; this does not automatically change the program.
The admin pending-program list shows the booking status as last fetched and can be refreshed.
Draft creation or revision requires a confirmed linked booking; the server checks this again.
An administrator can create one contract draft from a pending program in **Pristilbud**,
entering its start and end dates manually. The draft uses the program's proposed price and
monthly amounts, not client-supplied prices. It is visible to the customer in their contracts;
it is not signed, accepted or active. Dates can be corrected by creating a replacement draft;
the previous version remains visible as superseded. Dates are not automatically reconciled
with the duration or later booking changes, and only unsigned drafts can be replaced.
Cancelling or rescheduling the linked first booking marks the pending program for administrative
review in the same transaction. The program is not automatically cancelled, but new or revised
contract drafts are blocked until the booking change is resolved; customer and admin views show
the review warning. An administrator can record a required note to mark the change reviewed;
this does not reactivate the program or make a cancelled booking valid.
For a cancelled first booking, an administrator can link a new confirmed booking for the same
customer, service and program selection. Any existing unsigned contract draft is superseded and
kept in the customer's contract history; the replacement booking still requires administrative
review and a new draft. The proposed price and pending program status remain unchanged.
After `npm --prefix functions run build`, run `npm run test:pricing` for the pricing unit tests.

Contract v1.2 is a draft. Its 21 sections are transcribed from the source DOCX, including its
unfilled fields; customer details are currently shown separately. Production customer and guardian
signatures, consent registration and guardian invitations remain disabled. Existing consents can
still be withdrawn. Existing guardian invitations
require the invited, verified email address to view
the draft. Customers can print a current unsigned draft and choose **Save as PDF** in their browser;
this is not an archived or signed contract PDF. The draft is fetched again before printing, and
the browser may require pop-ups to be allowed. No contract functionality should be used for real agreements.

To start a local development server, run:

```bash
ng serve
```

Once the server is running, open your browser and navigate to `http://localhost:4200/`. The application will automatically reload whenever you modify any of the source files.

## Code scaffolding

Angular CLI includes powerful code scaffolding tools. To generate a new component, run:

```bash
ng generate component component-name
```

For a complete list of available schematics (such as `components`, `directives`, or `pipes`), run:

```bash
ng generate --help
```

## Building

To build the project run:

```bash
ng build
```

This will compile your project and store the build artifacts in the `dist/` directory. By default, the production build optimizes your application for performance and speed.

## Running unit tests

To execute unit tests with the [Vitest](https://vitest.dev/) test runner, use the following command:

```bash
ng test
```

## Frontend loading and dates

Feature routes load their components on demand. Frontend code using Moment should import the
[configured date helper](./src/app/modules/core/helpers/date-time.ts), which preserves Danish
locale and the Europe/Copenhagen timezone without loading Moment on every page.

Run `npm run typecheck:strict` to check the recipe utilities with strict null checks. More
frontend files can be added to `tsconfig.strict.json` as they are migrated.

## Booking calendar subscription

The admin booking view provides a public read-only iCalendar URL. It contains only generic
"Busy" events and their times, but anyone with the URL can view those times. Google Calendar
can subscribe using **Other calendars > From URL** on a computer. Updates depend on Google's
refresh schedule and may be delayed; changes made in Google do not update the website. Deploy
the booking functions and frontend together before using the subscription.

Admins can click a free half-hour start in the calendar to create a
booking for an existing customer. The date and start time can be adjusted in the form, with
start times in 15-minute increments. Admin
durations are 30, 60, 90 or 120 minutes, independently of customer booking periods; blocked times can be overridden, but
past times and overlapping bookings are rejected. The customer receives a confirmation email;
if delivery fails, the booking remains saved and the admin is warned. Deploy the new admin
function and frontend together to enable this feature.
On phones, the calendar opens on today and the arrows navigate one day at a time.

## Admin profile editor

The admin profile editor updates the selected customer, not the signed-in administrator.
Changing the email also changes the customer's login email. Upcoming bookings are read-only
here and can be changed in the booking calendar. Deploy the `admin-updateUserProfile` function
before using the updated editor.

## Admin reviews

The admin menu's **Anmeldelser** view lists reviews and allows administrators to delete them or
create a review without an image by selecting an existing client profile. The client's name and
age are copied from the profile when the review is created. New reviews appear on the home page.
Deleting a review also deletes its uploaded image, if present.
Deploy `storage-createReview` and `storage-deleteReview` together with the frontend.

## Recipe categories

Administrators add recipients one at a time ("Tilføj modtager"), pick a user (or "Alle") from a dropdown, choose Morgenmad, Frokost, Aftensmad, or Snack for that recipient and confirm with "Næste". Each recipient can therefore have a different category (stored in `recipe.receiverCategories`; `recipe.category` mirrors the first recipient for backwards compatibility). Existing recipes without a category remain available under "Ikke kategoriseret" until an administrator assigns one. The recipe overview continues to show shared and personally assigned recipes separately.

The recipe category is stored by the Firebase storage functions, so deploy the updated functions along with the frontend when releasing this change.

Recipe and training-program detail views use the `recipe` and `program` URL query parameters.
Browser back and forward navigate between the overview and detail views. A detail link only
displays an item available in the current user's recipe or program collection.

## Training program notifications

When saving an active program update, administrators choose whether to email the recipient.
New active programs still send an email automatically; archived programs do not send one.
If the program is saved but the email fails, the administrator receives a warning. Deploy the
training functions together with the frontend to use this option.

## Training Reps/Tid migration

The administrator Reps/Tid fields accept numeric values (including decimal comma or point).
Existing free-text values can be migrated to their first number in both training programs and
exercise-library templates. Values without a number are left unchanged and reported for manual
review. Migration does not convert time units; for example, `10 min` becomes `10`.

The migration requires application default credentials with Firestore read/write access. Pause
exercise and program editing, deploy the updated application, and first run a read-only preview:

```powershell
node functions\scripts\migrate-reps.cjs --project PROJECT_ID
```

After reviewing the counts and verifying a Firestore backup, apply the migration with a new,
private backup file path outside the repository:

```powershell
node functions\scripts\migrate-reps.cjs --project PROJECT_ID --apply --backup C:\private\reps-backup.json
```

The backup records original and replacement values before any writes. The migration fails if a
document changes between the read and write; if interrupted, review the output and backup, then
rerun with a new backup file. The migration is safe to rerun on already converted values.

## Running end-to-end tests

For end-to-end (e2e) testing, run:

```bash
ng e2e
```

Angular CLI does not come with an end-to-end testing framework by default. You can choose one that suits your needs.

## Additional Resources

For more information on using the Angular CLI, including detailed command references, visit the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.
