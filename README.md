# TobiasfitnessWebsite

This project was generated using [Angular CLI](https://github.com/angular/angular-cli) version 21.2.2.

## Development server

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
