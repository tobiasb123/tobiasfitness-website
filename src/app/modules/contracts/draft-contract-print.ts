export function renderDraftContractPrint(
  document: Document,
  contract: { id: string; templateVersion: string; acceptedDocumentText: string },
): void {
  const charset = document.createElement('meta');
  charset.setAttribute('charset', 'utf-8');
  const title = document.createElement('title');
  title.textContent = 'TBFitness - kontraktkladde';
  const style = document.createElement('style');
  style.textContent = `
    @page { size: A4; margin: 18mm; }
    body { font-family: Arial, sans-serif; color: #111; line-height: 1.45; }
    h1 { font-size: 18pt; }
    .notice { border: 2px solid #111; padding: 8pt; font-weight: bold; }
    pre { white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; }
    @media print { .instructions { display: none; } }
  `;
  document.head.replaceChildren(charset, title, style);

  const instructions = document.createElement('p');
  instructions.className = 'instructions';
  instructions.textContent = 'Vælg "Gem som PDF" i udskriftsdialogen. Denne side viser den kladde, der blev hentet; senere ændringer vises ikke her.';
  const printButton = document.createElement('button');
  printButton.className = 'instructions';
  printButton.type = 'button';
  printButton.textContent = 'Åbn udskriftsdialog';
  printButton.addEventListener('click', () => document.defaultView?.print());
  const heading = document.createElement('h1');
  heading.textContent = 'Forløbsaftale - kladde';
  const notice = document.createElement('p');
  notice.className = 'notice';
  notice.textContent = 'KLADDE - IKKE UNDERSKREVET. Aftalen afventer juridisk godkendelse.';
  const metadata = document.createElement('p');
  metadata.textContent = `Kontrakt-ID: ${contract.id} · Version: ${contract.templateVersion}`;
  const text = document.createElement('pre');
  text.textContent = contract.acceptedDocumentText;
  document.body.replaceChildren(instructions, printButton, heading, notice, metadata, text);
}
