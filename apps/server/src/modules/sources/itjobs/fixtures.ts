// Test data in the format of https://www.itjobs.pt/api/docs/job, with invented companies and contacts.

/** Long enough to count as a complete description. */
export const longBody =
  '<p><strong>T&eacute;cnico de Suporte Linux</strong></p><ul>' +
  '<li>Administra&ccedil;&atilde;o de servidores Linux e apoio a utilizadores internos</li>'.repeat(6) +
  '</ul>';

export function itJobsItem(changes: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 500001,
    company: {
      id: 2043,
      name: 'Empresa Exemplo',
      logo: 'https://static.example.com/logo.png',
      description: '...',
      address: 'Rua Privada, 1',
      phone: 210000001,
      fax: '210 000 002',
      email: 'recrutadora@example.com',
      url: 'http://www.example.com',
      slug: 'empresa-exemplo',
    },
    companyId: 2043,
    title: ' Técnico de Suporte Linux ',
    body: longBody,
    ref: ' #5689409',
    salaryMin: 16800,
    salaryMax: 21000,
    types: [{ id: '1', name: 'Full Time' }],
    contracts: [{ id: '2', name: 'Contrato sem termo' }],
    locations: [{ id: '14', name: 'Lisboa' }],
    country: 'PT',
    workModel: 2,
    publishedAt: '2026-07-06 13:37:20',
    updatedAt: '2026-12-01 09:00:00',
    slug: 'tecnico-de-suporte-linux',
    ...changes,
  };
}
