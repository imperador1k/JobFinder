import { expect, test } from 'vitest';
import { htmlToText } from './html-to-text.ts';

test('keeps paragraphs, line breaks and lists readable', () => {
  const html =
    '<p><strong>Fun&ccedil;&atilde;o</strong></p><ul><li>Linux</li><li style="text-align:left">Redes</li></ul><p>Lisboa<br/>Porto</p>';
  expect(htmlToText(html)).toBe('Função\n\n- Linux\n- Redes\nLisboa\nPorto');
});

test.each([
  ['Sal&aacute;rio &euro;&nbsp;1&#48;00 &#x2013; J&uacute;nior', 'Salário € 1000 – Júnior'],
  ['&Agrave;s 9h &yuml;', 'Às 9h ÿ'],
  ['R&amp;D, &lt;b&gt; stays text', 'R&D, <b> stays text'],
  ['&unknown; &#0; &#x110000; AT&T', '&unknown; &#0; &#x110000; AT&T'],
  ['experiência < 2 anos e > 1', 'experiência < 2 anos e > 1'],
  ['a<script>alert("x")</script>b', 'ab'],
  ['one\r\n\r\n\r\n\r\n  two \t three ', 'one\n\ntwo three'],
  ['  <p> </p> ', ''],
  // Seen in real listings: HTML encoded twice, bullets from Word and invisible characters.
  ['<p>&lt;h3&gt;Sobre n&amp;oacute;s&lt;/h3&gt;&lt;p&gt;R&amp;amp;D&lt;/p&gt;</p>', 'Sobre nós\nR&D'],
  [`${String.fromCodePoint(0xf0b7)} Linux${String.fromCodePoint(0x200b)}`, '• Linux'],
])('converts %j', (html, text) => {
  expect(htmlToText(html)).toBe(text);
});
