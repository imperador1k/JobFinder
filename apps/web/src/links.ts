import { references } from '@jobfinder/shared';

export { references };

export async function alertLinks(buffer: ArrayBuffer) {
  if (buffer.byteLength > 2_000_000) throw new Error('Mensagem demasiado grande');
  const { default: PostalMime } = await import('postal-mime');
  const mail = await PostalMime.parse(buffer);
  // Never render mail HTML or fetch images and redirects.
  return references([mail.text, mail.html].join('\n'));
}
