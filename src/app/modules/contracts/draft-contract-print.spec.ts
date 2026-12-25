import { renderDraftContractPrint } from './draft-contract-print';

describe('renderDraftContractPrint', () => {
  it('preserves long Unicode text literally and clearly labels it as an unsigned draft', () => {
    const doc = document.implementation.createHTMLDocument();
    const text = `${'Aftale ☒ ☐ æøå\n'.repeat(500)}</pre><script>unexpected()</script>`;
    renderDraftContractPrint(doc, { id: 'draft-id', templateVersion: '1.2', acceptedDocumentText: text });
    expect(doc.querySelector('pre')?.textContent).toBe(text);
    expect(doc.querySelector('script')).toBeNull();
    expect(doc.body.textContent).toContain('KLADDE - IKKE UNDERSKREVET');
    expect(doc.body.textContent).toContain('Kontrakt-ID: draft-id');
    expect(doc.querySelector('meta')?.getAttribute('charset')).toBe('utf-8');
  });
});
