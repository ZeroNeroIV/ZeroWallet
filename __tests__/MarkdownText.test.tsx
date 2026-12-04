import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { ThemeProvider } from '../src/contexts/ThemeContext';
import { parseMarkdownBlocks, MarkdownText } from '../src/components/chat/MarkdownText';

describe('MarkdownText', () => {
  it('parses headings, lists, blockquotes, tables, code blocks, and paragraphs', () => {
    const md = [
      '## Monthly Summary',
      '',
      'Here is your **spending** breakdown:',
      '',
      '- **Food:** `$120.00`',
      '- *Transport:* $45.00',
      '',
      '> Keep dining under $150/mo.',
      '',
      '| Category | Amount |',
      '| --- | ---: |',
      '| Food | $120.00 |',
      '',
      '```json',
      '{"status":"ok"}',
      '```',
    ].join('\n');

    const blocks = parseMarkdownBlocks(md);
    expect(blocks.map((b) => b.type)).toEqual([
      'heading',
      'paragraph',
      'list_item',
      'list_item',
      'blockquote',
      'table',
      'code_block',
    ]);
  });

  it('renders formatted markdown text cleanly without raw markdown delimiters', () => {
    const md = '### Insight\n- **Savings:** `25%` of income\n\nTotal: **$500**';
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <ThemeProvider>
          <MarkdownText content={md} />
        </ThemeProvider>
      );
    });

    const joined = JSON.stringify(renderer.toJSON());

    expect(joined).toContain('Insight');
    expect(joined).toContain('Savings:');
    expect(joined).toContain('25%');
    expect(joined).toContain('$500');
    expect(joined).not.toContain('**');
    expect(joined).not.toContain('###');
  });
});
