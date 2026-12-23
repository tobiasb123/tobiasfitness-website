import { defineSecret } from 'firebase-functions/params';
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';

export const mailgunApiKey = defineSecret('MAILGUN_API_KEY');

const MAILGUN_BASE_URL = 'https://api.eu.mailgun.net';
const MAILGUN_DOMAIN = 'pt.tbfitness.dk';
const MAIL_FROM = 'TBFitness <pt@tbfitness.dk>';

export const escapeMailText = (value: string): string =>
  value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character] || character);

export const sendMail = async (mail: string, subject: string, html: string): Promise<void> => {
  if (process.env.FUNCTIONS_EMULATOR === 'true') {
    if (process.env.GCLOUD_PROJECT !== 'demo-tbfitness' ||
        !['127.0.0.1:8080', 'localhost:8080'].includes(process.env.FIRESTORE_EMULATOR_HOST ?? '')) {
      throw new HttpsError('failed-precondition', 'E-mail kræver det lokale testmiljø');
    }
    await getFirestore().collection('emulator-mail').add({
      to: mail,
      subject,
      html,
      createdAt: new Date().toISOString(),
    });
    return;
  }

  if (process.env.GCLOUD_PROJECT === 'demo-tbfitness') {
    throw new HttpsError('failed-precondition', 'Testprojektet kan ikke sende e-mails');
  }

  const body = new URLSearchParams({ from: MAIL_FROM, to: mail, subject, html });

  const response = await fetch(`${MAILGUN_BASE_URL}/v3/${MAILGUN_DOMAIN}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`api:${mailgunApiKey.value().trim()}`).toString('base64')}`,
    },
    body,
  });

  if (!response.ok) {
    console.error('Mailgun fejl', response.status, await response.text());
    throw new HttpsError('internal', 'Mailen kunne ikke sendes');
  }
};
