import {
  QueryBuilderOperationDefinition,
  QueryBuilderOperation,
  QueryBuilderLabelFilter,
  QueryModellerBase,
  VisualQuery,
  VisualQueryBinary,
} from '@grafana/experimental';

import { LabelParamEditor } from './LabelParamEditor';

const AGGREGATIONS = 'Aggregations';
const RANGE_FUNCTIONS = 'Range functions';
const FUNCTIONS = 'Functions';
const BINARY_OPS = 'Binary operations';
const TRIGONOMETRIC = 'Trigonometric';
const TIME = 'Time functions';

const RANGE_OPTS = ['$__rate_interval', '$__interval', '1m', '5m', '10m', '15m', '1h'];

type Def = QueryBuilderOperationDefinition;

const addOp = (def: Def, query: VisualQuery): VisualQuery => ({
  ...query,
  operations: [...query.operations, { id: def.id, params: [...def.defaultParams] }],
});

function aggDef(id: string): Def {
  return { id, name: id, params: [], defaultParams: [], category: AGGREGATIONS,
    renderer: (op, _d, inner) => `${id}(${inner})`, addOperationHandler: addOp };
}

function aggByDef(id: string): Def {
  return { id: `__${id}_by`, name: `${id} by`, params: [{ name: 'Label', type: 'string', restParam: true, optional: true, editor: LabelParamEditor }],
    defaultParams: [''], category: AGGREGATIONS,
    renderer: (op, _d, inner) => { const l = op.params.filter(p => p !== '').join(', '); return l ? `${id} by(${l}) (${inner})` : `${id}(${inner})`; },
    addOperationHandler: addOp };
}

function aggWithoutDef(id: string): Def {
  return { id: `__${id}_without`, name: `${id} without`, params: [{ name: 'Label', type: 'string', restParam: true, optional: true, editor: LabelParamEditor }],
    defaultParams: [''], category: AGGREGATIONS,
    renderer: (op, _d, inner) => { const l = op.params.filter(p => p !== '').join(', '); return l ? `${id} without(${l}) (${inner})` : `${id}(${inner})`; },
    addOperationHandler: addOp };
}

function rangeDef(id: string): Def {
  return { id, name: id, params: [{ name: 'Range', type: 'string', options: RANGE_OPTS }],
    defaultParams: ['$__rate_interval'], category: RANGE_FUNCTIONS,
    renderer: (op, _d, inner) => `${id}(${inner}[${op.params[0]}])`, addOperationHandler: addOp };
}

function simpleFnDef(id: string, cat: string = FUNCTIONS): Def {
  return { id, name: id, params: [], defaultParams: [], category: cat,
    renderer: (_op, _d, inner) => `${id}(${inner})`, addOperationHandler: addOp };
}

function fnWithParamDef(id: string, paramName: string, defaultVal: number | string, cat: string = FUNCTIONS): Def {
  return { id, name: id, params: [{ name: paramName, type: typeof defaultVal === 'number' ? 'number' : 'string' }],
    defaultParams: [defaultVal], category: cat,
    renderer: (op, _d, inner) => `${id}(${op.params[0]}, ${inner})`, addOperationHandler: addOp };
}

function binaryDef(id: string, name: string, symbol: string): Def {
  return { id, name, params: [{ name: 'Value', type: 'number' }], defaultParams: [2], category: BINARY_OPS,
    renderer: (op, _d, inner) => `${inner} ${symbol} ${op.params[0]}`, addOperationHandler: addOp };
}

function comparisonDef(id: string, name: string, symbol: string): Def {
  return { id, name, params: [{ name: 'Value', type: 'number' }], defaultParams: [0], category: BINARY_OPS,
    renderer: (op, _d, inner) => `${inner} ${symbol} ${op.params[0]}`, addOperationHandler: addOp };
}

const AGGREGATION_IDS = ['sum', 'avg', 'min', 'max', 'count', 'stddev', 'stdvar', 'group', 'count_values', 'quantile', 'topk', 'bottomk'];

const operationDefinitions: Def[] = [
  // Aggregations
  ...AGGREGATION_IDS.map(aggDef),
  ...AGGREGATION_IDS.map(aggByDef),
  ...AGGREGATION_IDS.map(aggWithoutDef),

  // Range functions
  rangeDef('rate'),
  rangeDef('irate'),
  rangeDef('increase'),
  rangeDef('delta'),
  rangeDef('idelta'),
  rangeDef('deriv'),
  rangeDef('changes'),
  rangeDef('resets'),
  rangeDef('avg_over_time'),
  rangeDef('min_over_time'),
  rangeDef('max_over_time'),
  rangeDef('sum_over_time'),
  rangeDef('count_over_time'),
  rangeDef('stddev_over_time'),
  rangeDef('last_over_time'),
  rangeDef('present_over_time'),
  rangeDef('absent_over_time'),
  rangeDef('quantile_over_time'),

  // Functions
  simpleFnDef('abs'),
  simpleFnDef('absent'),
  simpleFnDef('ceil'),
  simpleFnDef('exp'),
  simpleFnDef('floor'),
  simpleFnDef('ln'),
  simpleFnDef('log2'),
  simpleFnDef('log10'),
  simpleFnDef('scalar'),
  simpleFnDef('sgn'),
  simpleFnDef('sort'),
  simpleFnDef('sort_desc'),
  simpleFnDef('sqrt'),
  simpleFnDef('vector'),
  simpleFnDef('timestamp'),
  fnWithParamDef('clamp_max', 'Max', 1),
  fnWithParamDef('clamp_min', 'Min', 0),
  fnWithParamDef('round', 'To nearest', 1),
  fnWithParamDef('histogram_quantile', 'Quantile', 0.95),
  { id: 'label_replace', name: 'label_replace', category: FUNCTIONS,
    params: [{ name: 'Dest label', type: 'string', editor: LabelParamEditor }, { name: 'Replacement', type: 'string' }, { name: 'Source label', type: 'string', editor: LabelParamEditor }, { name: 'Regex', type: 'string' }],
    defaultParams: ['', '$1', '', '(.*)'],
    renderer: (op, _d, inner) => `label_replace(${inner}, "${op.params[0]}", "${op.params[1]}", "${op.params[2]}", "${op.params[3]}")`,
    addOperationHandler: addOp },
  { id: 'label_join', name: 'label_join', category: FUNCTIONS,
    params: [{ name: 'Dest label', type: 'string', editor: LabelParamEditor }, { name: 'Separator', type: 'string' }, { name: 'Source labels', type: 'string', restParam: true, editor: LabelParamEditor }],
    defaultParams: ['', ',', ''],
    renderer: (op, _d, inner) => { const srcs = op.params.slice(2).filter(p => p !== '').map(p => `"${p}"`).join(', '); return `label_join(${inner}, "${op.params[0]}", "${op.params[1]}", ${srcs})`; },
    addOperationHandler: addOp },
  { id: 'predict_linear', name: 'predict_linear', category: FUNCTIONS,
    params: [{ name: 'Range', type: 'string', options: RANGE_OPTS }, { name: 'Seconds', type: 'number' }],
    defaultParams: ['$__rate_interval', 3600],
    renderer: (op, _d, inner) => `predict_linear(${inner}[${op.params[0]}], ${op.params[1]})`,
    addOperationHandler: addOp },
  { id: 'holt_winters', name: 'holt_winters', category: FUNCTIONS,
    params: [{ name: 'Range', type: 'string', options: RANGE_OPTS }, { name: 'Smoothing', type: 'number' }, { name: 'Trend', type: 'number' }],
    defaultParams: ['$__rate_interval', 0.5, 0.5],
    renderer: (op, _d, inner) => `holt_winters(${inner}[${op.params[0]}], ${op.params[1]}, ${op.params[2]})`,
    addOperationHandler: addOp },

  // Binary operations
  binaryDef('__multiply_by', 'Multiply by', '*'),
  binaryDef('__divide_by', 'Divide by', '/'),
  binaryDef('__addition', 'Add', '+'),
  binaryDef('__subtraction', 'Subtract', '-'),
  binaryDef('__modulo', 'Modulo', '%'),
  binaryDef('__exponent', 'Power', '^'),
  comparisonDef('__equal_to', 'Equal to', '=='),
  comparisonDef('__not_equal_to', 'Not equal to', '!='),
  comparisonDef('__greater_than', 'Greater than', '>'),
  comparisonDef('__less_than', 'Less than', '<'),
  comparisonDef('__greater_or_equal', 'Greater or equal', '>='),
  comparisonDef('__less_or_equal', 'Less or equal', '<='),

  // Trigonometric
  simpleFnDef('acos', TRIGONOMETRIC),
  simpleFnDef('acosh', TRIGONOMETRIC),
  simpleFnDef('asin', TRIGONOMETRIC),
  simpleFnDef('asinh', TRIGONOMETRIC),
  simpleFnDef('atan', TRIGONOMETRIC),
  simpleFnDef('atanh', TRIGONOMETRIC),
  simpleFnDef('cos', TRIGONOMETRIC),
  simpleFnDef('cosh', TRIGONOMETRIC),
  simpleFnDef('sin', TRIGONOMETRIC),
  simpleFnDef('sinh', TRIGONOMETRIC),
  simpleFnDef('tan', TRIGONOMETRIC),
  simpleFnDef('tanh', TRIGONOMETRIC),
  simpleFnDef('deg', TRIGONOMETRIC),
  simpleFnDef('rad', TRIGONOMETRIC),
  simpleFnDef('pi', TRIGONOMETRIC),

  // Time functions
  simpleFnDef('day_of_month', TIME),
  simpleFnDef('day_of_week', TIME),
  simpleFnDef('day_of_year', TIME),
  simpleFnDef('days_in_month', TIME),
  simpleFnDef('hour', TIME),
  simpleFnDef('minute', TIME),
  simpleFnDef('month', TIME),
  simpleFnDef('time', TIME),
  simpleFnDef('year', TIME),
];

class PromQLQueryModeller extends QueryModellerBase {
  constructor() {
    super(operationDefinitions);
    this.setOperationCategories([AGGREGATIONS, RANGE_FUNCTIONS, FUNCTIONS, BINARY_OPS, TRIGONOMETRIC, TIME]);
  }

  renderOperations(queryString: string, operations: QueryBuilderOperation[]): string {
    let result = queryString;
    for (const op of operations) {
      const def = this.getOperationDefinition(op.id);
      if (def) {
        result = def.renderer(op, def, result);
      }
    }
    return result;
  }

  renderBinaryQueries(_qs: string, _bq?: Array<VisualQueryBinary<VisualQuery>>): string { return ''; }

  renderLabels(labels: QueryBuilderLabelFilter[]): string {
    const needsQuote = (name: string) => !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name);
    const parts = labels.filter(l => l.label && l.value).map(l => {
      const name = needsQuote(l.label) ? `"${l.label}"` : l.label;
      return `${name}${l.op}"${l.value}"`;
    });
    return parts.length > 0 ? `{${parts.join(', ')}}` : '';
  }

  renderQuery(query: VisualQuery): string {
    const metric = query.metric || '';
    const needsQuote = (name: string) => !/^[a-zA-Z_:][a-zA-Z0-9_:]*$/.test(name);
    if (metric && needsQuote(metric)) {
      // Metric names with dots/special chars must use __name__ matcher
      const allLabels = [{ label: '__name__', op: '=', value: metric }, ...(query.labels || [])];
      const labelStr = this.renderLabels(allLabels);
      let result = labelStr;
      if (!result) { return ''; }
      return this.renderOperations(result, query.operations);
    }
    const labels = this.renderLabels(query.labels);
    let result = metric + labels;
    if (!result) { return ''; }
    return this.renderOperations(result, query.operations);
  }
}

export const promqlModeller = new PromQLQueryModeller();
