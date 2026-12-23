const { createRequire } = require('node:module');
const path = require('node:path');
const requireFunctions = createRequire(path.join(__dirname, '..', 'functions', 'package.json'));
const { initializeApp } = requireFunctions('firebase-admin/app');
const { getFirestore } = requireFunctions('firebase-admin/firestore');

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
const app = initializeApp({ projectId: 'demo-tbfitness' });

const service = {
  title: 'Testforløb',
  price: '500 kr.',
  time: '60 min.',
  image: '/Tobias_Bastholm_Fitness_Logo.png',
  description: 'En opdigtet ydelse til lokal test.',
  serviceType: 'physical',
  durationMinutes: 60,
  active: true,
  requiresContract: false,
  requiresScheduling: true,
  oneTimePriceOre: 50000,
};

async function main() {
  try {
    await getFirestore(app).collection('services').doc('test-service').create(service);
    console.log('Testydelsen blev oprettet i den lokale Firestore-emulator.');
  } catch (error) {
    if (error.code !== 6) throw error;
    console.log('Testydelsen findes allerede og blev ikke ændret.');
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
