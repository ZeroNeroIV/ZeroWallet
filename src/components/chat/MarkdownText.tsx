import React, { useMemo } from 'react';
import { View, Text, StyleSheet, Linking, ScrollView } from 'react-native';
import { useThemeColors } from '../../hooks/useThemeColors';
import { typography } from '../../theme/typography';
import { spacing } from '../../theme/spacing';

interface MarkdownTextProps {
  content: string;
}

type BlockNode =
  | { type: 'heading'; level: number; text: string }
  | { type: 'code_block'; language?: string; code: string }
  | { type: 'blockquote'; text: string }
  | { type: 'list_item'; ordered: boolean; marker: string; text: string }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'hr' }
  | { type: 'paragraph'; text: string };

const TABLE_SEPARATOR_RE = /^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*(?:\s*:?-{3,}:?\s*)?\|?\s*$/;

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

export function parseMarkdownBlocks(markdown: string): BlockNode[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: BlockNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block
    const fenceMatch = trimmed.match(/^```(\w*)\s*$/);
    if (fenceMatch) {
      const language = fenceMatch[1] || undefined;
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++; // consume closing ```
      blocks.push({ type: 'code_block', language, code: codeLines.join('\n') });
      continue;
    }

    // Horizontal rule
    if (/^(?:---|\*\*\*|___)\s*$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }

    // Heading
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length,
        text: headingMatch[2].trim(),
      });
      i++;
      continue;
    }

    // Table (header + separator + rows)
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      TABLE_SEPARATOR_RE.test(lines[i + 1])
    ) {
      const headers = splitTableRow(line);
      i += 2; // skip header and separator
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push({ type: 'blockquote', text: quoteLines.join('\n') });
      continue;
    }

    // Unordered list item
    const ulMatch = line.match(/^\s*[-*+]\s+(.+)$/);
    if (ulMatch) {
      blocks.push({ type: 'list_item', ordered: false, marker: '•', text: ulMatch[1] });
      i++;
      continue;
    }

    // Ordered list item
    const olMatch = line.match(/^\s*(\d+\.)\s+(.+)$/);
    if (olMatch) {
      blocks.push({ type: 'list_item', ordered: true, marker: olMatch[1], text: olMatch[2] });
      i++;
      continue;
    }

    // Paragraph (coalesce contiguous plain lines)
    const paraLines: string[] = [trimmed];
    i++;
    while (i < lines.length) {
      const next = lines[i];
      const nextTrimmed = next.trim();
      if (
        !nextTrimmed ||
        nextTrimmed.startsWith('```') ||
        /^(?:#{1,4}\s+|>\s?|[-*+]\s+|\d+\.\s+|(?:---|\*\*\*|___)\s*$)/.test(nextTrimmed) ||
        (next.includes('|') && i + 1 < lines.length && TABLE_SEPARATOR_RE.test(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(nextTrimmed);
      i++;
    }
    blocks.push({ type: 'paragraph', text: paraLines.join(' ') });
  }

  return blocks;
}

const INLINE_TOKEN_RE =
  /(\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|\*[^*\n]+\*|_[^_\n]+_|`[^`\n]+`|\[[^\]]+\]\([^)]+\))/g;

function renderInlineNodes(
  text: string,
  styles: ReturnType<typeof createStyles>,
  keyPrefix: string,
): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  INLINE_TOKEN_RE.lastIndex = 0;
  while ((match = INLINE_TOKEN_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    const key = `${keyPrefix}-${idx++}`;

    if (token.startsWith('***') && token.endsWith('***')) {
      nodes.push(
        <Text key={key} style={styles.boldItalic}>
          {token.slice(3, -3)}
        </Text>
      );
    } else if (
      (token.startsWith('**') && token.endsWith('**')) ||
      (token.startsWith('__') && token.endsWith('__'))
    ) {
      nodes.push(
        <Text key={key} style={styles.bold}>
          {token.slice(2, -2)}
        </Text>
      );
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      nodes.push(
        <Text key={key} style={styles.strikethrough}>
          {token.slice(2, -2)}
        </Text>
      );
    } else if (
      (token.startsWith('*') && token.endsWith('*')) ||
      (token.startsWith('_') && token.endsWith('_'))
    ) {
      nodes.push(
        <Text key={key} style={styles.italic}>
          {token.slice(1, -1)}
        </Text>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <Text key={key} style={styles.inlineCode}>
          {token.slice(1, -1)}
        </Text>
      );
    } else if (token.startsWith('[')) {
      const linkMatch = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (linkMatch) {
        const label = linkMatch[1];
        const url = linkMatch[2];
        nodes.push(
          <Text
            key={key}
            style={styles.link}
            onPress={() => {
              if (/^https?:\/\//i.test(url)) {
                Linking.openURL(url).catch(() => {});
              }
            }}
          >
            {label}
          </Text>
        );
      } else {
        nodes.push(token);
      }
    }

    lastIndex = INLINE_TOKEN_RE.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

export const MarkdownText: React.FC<MarkdownTextProps> = React.memo(({ content }) => {
  const themeColors = useThemeColors();
  const styles = useMemo(() => createStyles(themeColors), [themeColors]);
  const blocks = useMemo(() => parseMarkdownBlocks(content || ''), [content]);

  return (
    <View style={styles.container}>
      {blocks.map((block, index) => {
        const key = `md-${index}`;
        switch (block.type) {
          case 'heading': {
            const headingStyle =
              block.level === 1
                ? styles.h1
                : block.level === 2
                ? styles.h2
                : styles.h3;
            return (
              <Text key={key} style={headingStyle}>
                {renderInlineNodes(block.text, styles, key)}
              </Text>
            );
          }
          case 'code_block':
            return (
              <View key={key} style={styles.codeBlock}>
                {block.language ? (
                  <Text style={styles.codeLang}>{block.language.toUpperCase()}</Text>
                ) : null}
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <Text style={styles.codeText}>{block.code}</Text>
                </ScrollView>
              </View>
            );
          case 'blockquote':
            return (
              <View key={key} style={styles.blockquote}>
                <Text style={styles.blockquoteText}>
                  {renderInlineNodes(block.text, styles, key)}
                </Text>
              </View>
            );
          case 'list_item':
            return (
              <View key={key} style={styles.listItem}>
                <Text style={styles.listMarker}>{block.marker}</Text>
                <Text style={styles.listText}>
                  {renderInlineNodes(block.text, styles, key)}
                </Text>
              </View>
            );
          case 'table':
            return (
              <ScrollView key={key} horizontal showsHorizontalScrollIndicator={false}>
                <View style={styles.table}>
                  <View style={styles.tableHeaderRow}>
                    {block.headers.map((h, hIdx) => (
                      <Text key={`${key}-h-${hIdx}`} style={styles.tableHeaderCell}>
                        {h}
                      </Text>
                    ))}
                  </View>
                  {block.rows.map((row, rIdx) => (
                    <View key={`${key}-r-${rIdx}`} style={styles.tableRow}>
                      {block.headers.map((_, cIdx) => (
                        <Text key={`${key}-c-${rIdx}-${cIdx}`} style={styles.tableCell}>
                          {row[cIdx] ?? ''}
                        </Text>
                      ))}
                    </View>
                  ))}
                </View>
              </ScrollView>
            );
          case 'hr':
            return <View key={key} style={styles.hr} />;
          case 'paragraph':
          default:
            return (
              <Text key={key} style={styles.paragraph}>
                {renderInlineNodes(block.text, styles, key)}
              </Text>
            );
        }
      })}
    </View>
  );
});

const createStyles = (theme: ReturnType<typeof useThemeColors>) =>
  StyleSheet.create({
    container: {
      gap: 6,
    },
    paragraph: {
      ...typography.body,
      color: theme.text,
      fontSize: 13,
      lineHeight: 19,
    },
    h1: {
      ...typography.h3,
      color: theme.text,
      fontSize: 16,
      fontWeight: '800',
      lineHeight: 22,
      marginTop: 4,
    },
    h2: {
      ...typography.body,
      color: theme.text,
      fontSize: 15,
      fontWeight: '700',
      lineHeight: 20,
      marginTop: 3,
    },
    h3: {
      ...typography.body,
      color: theme.text,
      fontSize: 13.5,
      fontWeight: '700',
      lineHeight: 19,
      marginTop: 2,
    },
    bold: {
      fontWeight: '700',
      color: theme.text,
    },
    italic: {
      fontStyle: 'italic',
    },
    boldItalic: {
      fontWeight: '700',
      fontStyle: 'italic',
    },
    strikethrough: {
      textDecorationLine: 'line-through',
      color: theme.textSecondary,
    },
    inlineCode: {
      fontFamily: 'monospace',
      fontSize: 12,
      backgroundColor: theme.background,
      color: theme.text,
    },
    link: {
      color: theme.primary,
      textDecorationLine: 'underline',
    },
    codeBlock: {
      backgroundColor: theme.background,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 4,
      padding: spacing.sm,
      gap: 4,
    },
    codeLang: {
      fontFamily: 'monospace',
      fontSize: 9,
      color: theme.textSecondary,
      fontWeight: '700',
      letterSpacing: 0.8,
    },
    codeText: {
      fontFamily: 'monospace',
      fontSize: 12,
      lineHeight: 17,
      color: theme.text,
    },
    blockquote: {
      borderLeftWidth: 2,
      borderLeftColor: theme.primary,
      paddingLeft: spacing.sm,
      paddingVertical: 2,
    },
    blockquoteText: {
      ...typography.body,
      color: theme.textSecondary,
      fontSize: 13,
      lineHeight: 18,
      fontStyle: 'italic',
    },
    listItem: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      paddingLeft: 4,
      gap: 6,
    },
    listMarker: {
      ...typography.body,
      color: theme.textSecondary,
      fontSize: 13,
      lineHeight: 19,
      fontWeight: '700',
      minWidth: 14,
    },
    listText: {
      flex: 1,
      ...typography.body,
      color: theme.text,
      fontSize: 13,
      lineHeight: 19,
    },
    table: {
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 4,
      overflow: 'hidden',
    },
    tableHeaderRow: {
      flexDirection: 'row',
      backgroundColor: theme.background,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
    },
    tableRow: {
      flexDirection: 'row',
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
    },
    tableHeaderCell: {
      minWidth: 88,
      paddingHorizontal: 8,
      paddingVertical: 6,
      fontSize: 11.5,
      fontWeight: '700',
      color: theme.text,
    },
    tableCell: {
      minWidth: 88,
      paddingHorizontal: 8,
      paddingVertical: 6,
      fontSize: 12,
      color: theme.text,
    },
    hr: {
      height: 1,
      backgroundColor: theme.border,
      marginVertical: 4,
    },
  });
