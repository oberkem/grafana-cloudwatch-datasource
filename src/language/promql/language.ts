import type * as monacoType from 'monaco-editor/esm/vs/editor/editor.api';

const AGGREGATION_OPERATORS = [
  'sum', 'min', 'max', 'avg', 'group', 'stddev', 'stdvar', 'count', 'count_values',
  'bottomk', 'topk', 'quantile',
];

const FUNCTIONS = [
  'abs', 'absent', 'absent_over_time', 'ceil', 'changes', 'clamp', 'clamp_max', 'clamp_min',
  'day_of_month', 'day_of_week', 'day_of_year', 'days_in_month', 'delta', 'deriv',
  'exp', 'floor', 'histogram_quantile', 'holt_winters', 'hour',
  'idelta', 'increase', 'irate', 'label_join', 'label_replace', 'ln', 'log2', 'log10',
  'minute', 'month', 'predict_linear', 'rate', 'resets', 'round', 'scalar', 'sgn',
  'sort', 'sort_desc', 'sqrt', 'time', 'timestamp', 'vector', 'year',
  'avg_over_time', 'min_over_time', 'max_over_time', 'sum_over_time', 'count_over_time',
  'quantile_over_time', 'stddev_over_time', 'stdvar_over_time', 'last_over_time',
  'present_over_time',
];

const MODIFIERS = ['bool', 'on', 'ignoring', 'group_left', 'group_right', 'offset', 'by', 'without'];

export const language: monacoType.languages.IMonarchLanguage = {
  defaultToken: '',
  tokenPostfix: '.promql',
  ignoreCase: false,
  brackets: [
    { open: '[', close: ']', token: 'delimiter.square' },
    { open: '(', close: ')', token: 'delimiter.parenthesis' },
    { open: '{', close: '}', token: 'delimiter.curly' },
  ],
  keywords: MODIFIERS,
  operators: ['=~', '!~', '!=', '==', '>=', '<=', '>', '<', '=', '+', '-', '*', '/', '%', '^', 'and', 'or', 'unless'],
  aggregations: AGGREGATION_OPERATORS,
  functions: FUNCTIONS,
  tokenizer: {
    root: [
      [/\$[a-zA-Z_]\w*/, 'variable'],
      { include: '@comments' },
      { include: '@whitespace' },
      { include: '@numbers' },
      { include: '@strings' },
      [/[{}()\[\]]/, '@brackets'],
      [/[,]/, 'delimiter'],
      [/=~|!~|!=|==|>=|<=|[><=!+\-*/%^]/, 'operator'],
      [/\b(?:and|or|unless)\b/, 'operator'],
      [/\d+[smhdwy]/, 'number'],
      [
        /[a-zA-Z_:][a-zA-Z0-9_:]*/,
        {
          cases: {
            '@aggregations': 'type',
            '@functions': 'predefined',
            '@keywords': 'keyword',
            '@default': 'identifier',
          },
        },
      ],
    ],
    whitespace: [[/\s+/, 'white']],
    comments: [[/#.*$/, 'comment']],
    numbers: [
      [/((\d+(\.\d*)?)|(\.\d+))([eE][+-]?\d+)?/, 'number'],
    ],
    strings: [
      [/"/, { token: 'string.quote', next: '@string_double' }],
      [/'/, { token: 'string.quote', next: '@string_single' }],
      [/`/, { token: 'string.quote', next: '@string_backtick' }],
    ],
    string_double: [
      [/[^\\"]+/, 'string'],
      [/\\./, 'string.escape'],
      [/"/, { token: 'string.quote', next: '@pop' }],
    ],
    string_single: [
      [/[^\\']+/, 'string'],
      [/\\./, 'string.escape'],
      [/'/, { token: 'string.quote', next: '@pop' }],
    ],
    string_backtick: [
      [/[^\\`]+/, 'string'],
      [/`/, { token: 'string.quote', next: '@pop' }],
    ],
  },
};

export const conf: monacoType.languages.LanguageConfiguration = {
  comments: { lineComment: '#' },
  brackets: [
    ['{', '}'],
    ['[', ']'],
    ['(', ')'],
  ],
  autoClosingPairs: [
    { open: '{', close: '}' },
    { open: '[', close: ']' },
    { open: '(', close: ')' },
    { open: '"', close: '"', notIn: ['string'] },
    { open: "'", close: "'", notIn: ['string'] },
    { open: '`', close: '`', notIn: ['string'] },
  ],
  surroundingPairs: [
    { open: '{', close: '}' },
    { open: '[', close: ']' },
    { open: '(', close: ')' },
    { open: '"', close: '"' },
    { open: "'", close: "'" },
    { open: '`', close: '`' },
  ],
};
