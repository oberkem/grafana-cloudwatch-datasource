import { monacoTypes } from '@grafana/ui';

import { LanguageDefinition } from '../monarch/register';
import { Completeable } from '../monarch/types';

type Monaco = typeof monacoTypes;

const AGGREGATIONS = [
  'sum', 'min', 'max', 'avg', 'group', 'stddev', 'stdvar', 'count', 'count_values',
  'bottomk', 'topk', 'quantile',
];

const FUNCTIONS = [
  'abs', 'absent', 'absent_over_time', 'ceil', 'changes', 'clamp', 'clamp_max', 'clamp_min',
  'delta', 'deriv', 'exp', 'floor', 'histogram_quantile', 'holt_winters',
  'idelta', 'increase', 'irate', 'label_join', 'label_replace', 'ln', 'log2', 'log10',
  'predict_linear', 'rate', 'resets', 'round', 'scalar', 'sgn',
  'sort', 'sort_desc', 'sqrt', 'time', 'timestamp', 'vector', 'year',
  'avg_over_time', 'min_over_time', 'max_over_time', 'sum_over_time', 'count_over_time',
  'quantile_over_time', 'stddev_over_time', 'stdvar_over_time', 'last_over_time',
  'present_over_time',
];

const MODIFIERS = ['by', 'without', 'on', 'ignoring', 'group_left', 'group_right', 'offset', 'bool'];

export class PromQLCompletionItemProvider implements Completeable {
  getCompletionProvider(monaco: Monaco, _lang: LanguageDefinition): monacoTypes.languages.CompletionItemProvider {
    return {
      provideCompletionItems(model, position) {
        const word = model.getWordUntilPosition(position);
        const range = {
          startLineNumber: position.lineNumber,
          endLineNumber: position.lineNumber,
          startColumn: word.startColumn,
          endColumn: word.endColumn,
        };

        const suggestions: monacoTypes.languages.CompletionItem[] = [
          ...FUNCTIONS.map((f) => ({
            label: f,
            kind: monaco.languages.CompletionItemKind.Function,
            insertText: f + '($0)',
            insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            range,
          })),
          ...AGGREGATIONS.map((a) => ({
            label: a,
            kind: monaco.languages.CompletionItemKind.Keyword,
            insertText: a + '($0)',
            insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            range,
          })),
          ...MODIFIERS.map((m) => ({
            label: m,
            kind: monaco.languages.CompletionItemKind.Keyword,
            insertText: m + ' ',
            range,
          })),
        ];

        return { suggestions };
      },
    };
  }
}
