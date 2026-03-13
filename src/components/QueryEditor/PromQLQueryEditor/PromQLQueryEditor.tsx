import { css } from '@emotion/css';
import { useCallback, useMemo } from 'react';

import { DataSourceApi, GrafanaTheme2, SelectableValue } from '@grafana/data';
import {
  EditorField,
  EditorRow,
  OperationList,
  OperationsEditorRow,
  QueryBuilderLabelFilter,
  QueryBuilderOperation,
  QueryOptionGroup,
  RawQuery,
  VisualQuery,
} from '@grafana/experimental';
import { AccessoryButton, EditorList, InputGroup } from '@grafana/plugin-ui';
import { AutoSizeInput, CodeEditor, Input, RadioButtonGroup, Select, useStyles2 } from '@grafana/ui';

import { CloudWatchMetricsQuery, MetricEditorMode } from '../../../types';
import { promqlModeller } from './PromQLQueryModeller';

const promqlGrammar = {
  comment: { pattern: /#.*/ },
  string: { pattern: /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/ },
  keyword: /\b(?:by|without|on|ignoring|group_left|group_right|bool|offset)\b/,
  function: /\b[a-zA-Z_]\w*(?=\s*\()/,
  number: /\b\d+\.?\d*(?:[eE][+-]?\d+)?(?:ms|s|m|h|d|w|y)?\b/,
  operator: /[+\-*/^%!<>=~]+|&&|\|\|/,
  punctuation: /[{}()\[\],]/,
};

interface Props {
  query: CloudWatchMetricsQuery;
  onChange: (query: CloudWatchMetricsQuery) => void;
  datasource?: DataSourceApi;
}

const FORMAT_OPTIONS: Array<SelectableValue<string>> = [
  { label: 'Time series', value: 'timeseries' },
  { label: 'Table', value: 'table' },
  { label: 'Heatmap', value: 'heatmap' },
];

const QUERY_TYPE_OPTIONS = [
  { label: 'Range', value: 'range' },
  { label: 'Instant', value: 'instant' },
  { label: 'Both', value: 'both' },
];

const OPERATOR_OPTIONS: Array<SelectableValue<string>> = [
  { label: '=', value: '=' },
  { label: '!=', value: '!=' },
  { label: '=~', value: '=~' },
  { label: '!~', value: '!~' },
];

interface PromVisualQuery extends VisualQuery {
  metric: string;
  labels: QueryBuilderLabelFilter[];
  operations: QueryBuilderOperation[];
}

function parseToVisual(expr: string): PromVisualQuery {
  const defaults: PromVisualQuery = { metric: '', labels: [], operations: [] };
  if (!expr) { return defaults; }
  const m = expr.trim().match(/([a-zA-Z_:][a-zA-Z0-9_:]*)\s*(\{[^}]*\})?/);
  if (!m) { return defaults; }
  const labels: QueryBuilderLabelFilter[] = [];
  if (m[2]) {
    const re = /([a-zA-Z_][a-zA-Z0-9_]*)\s*(=~|!~|!=|=)\s*"([^"]*)"/g;
    let match;
    while ((match = re.exec(m[2])) !== null) {
      labels.push({ label: match[1], op: match[2], value: match[3] });
    }
  }
  return { metric: m[1] || '', labels, operations: [] };
}

function renderLabelFilter(
  item: Partial<QueryBuilderLabelFilter>,
  onChange: (item: QueryBuilderLabelFilter) => void,
  onDelete: () => void
) {
  return (
    <InputGroup>
      <Input
        placeholder="label"
        value={item.label ?? ''}
        onChange={(e) => onChange({ label: e.currentTarget.value, op: item.op ?? '=', value: item.value ?? '' })}
        width={12}
      />
      <Select
        value={OPERATOR_OPTIONS.find((o) => o.value === (item.op ?? '='))}
        options={OPERATOR_OPTIONS}
        onChange={(v) => onChange({ label: item.label ?? '', op: v.value ?? '=', value: item.value ?? '' })}
        width={7}
      />
      <Input
        placeholder="value"
        value={item.value ?? ''}
        onChange={(e) => onChange({ label: item.label ?? '', op: item.op ?? '=', value: e.currentTarget.value })}
        width={12}
      />
      <AccessoryButton aria-label="remove" icon="times" variant="secondary" onClick={onDelete} />
    </InputGroup>
  );
}

// ---- Builder Mode ----
const PromQLBuilder = ({ query, onChange, datasource }: Props) => {
  const styles = useStyles2(getBuilderStyles);

  const visualQuery = useMemo<PromVisualQuery>(() => {
    if (query.promqlVisualQuery) {
      return query.promqlVisualQuery as unknown as PromVisualQuery;
    }
    return parseToVisual(query.promqlExpression || '');
  }, [query.promqlVisualQuery, query.promqlExpression]);

  const updateQuery = useCallback(
    (updated: PromVisualQuery) => {
      const expr = promqlModeller.renderQuery(updated);
      onChange({ ...query, promqlExpression: expr, promqlVisualQuery: updated as any });
    },
    [query, onChange]
  );

  const onLabelsChange = useCallback(
    (newItems: Array<Partial<QueryBuilderLabelFilter>>) => {
      const labels = newItems.map((item): QueryBuilderLabelFilter => ({
        label: item.label ?? '',
        op: item.op ?? '=',
        value: item.value ?? '',
      }));
      updateQuery({ ...visualQuery, labels });
    },
    [visualQuery, updateQuery]
  );

  const onOperationsChange = useCallback(
    (updatedQuery: PromVisualQuery) => { updateQuery(updatedQuery); },
    [updateQuery]
  );

  const generatedExpr = promqlModeller.renderQuery(visualQuery);

  return (
    <div className={styles.wrapper}>
      <EditorRow>
        <EditorField label="Metric">
          <Select
            value={visualQuery.metric ? { label: visualQuery.metric, value: visualQuery.metric } : null}
            options={visualQuery.metric ? [{ label: visualQuery.metric, value: visualQuery.metric }] : []}
            onChange={(v) => updateQuery({ ...visualQuery, metric: v?.value || '' })}
            allowCustomValue
            placeholder="Select metric"
            width={25}
            isClearable
            onCreateOption={(v) => updateQuery({ ...visualQuery, metric: v })}
            formatCreateLabel={(v) => `Use: ${v}`}
          />
        </EditorField>
        <EditorField label="Label filters">
          <EditorList
            items={visualQuery.labels}
            onChange={onLabelsChange}
            renderItem={renderLabelFilter}
          />
        </EditorField>
      </EditorRow>

      <OperationsEditorRow>
        <OperationList
          queryModeller={promqlModeller}
          query={visualQuery}
          onChange={onOperationsChange as any}
          onRunQuery={() => {}}
          datasource={datasource as DataSourceApi}
        />
      </OperationsEditorRow>

      {generatedExpr && (
        <RawQuery query={generatedExpr} language={{ grammar: promqlGrammar as any, name: 'promql' }} />
      )}
    </div>
  );
};

// ---- Code Mode ----
const PromQLCodeEditor = ({ query, onChange }: Props) => {
  const styles = useStyles2(getCodeStyles);
  const onExprChange = useCallback(
    (expr: string) => { onChange({ ...query, promqlExpression: expr }); },
    [query, onChange]
  );

  return (
    <div className={styles.codeEditorContainer}>
      <CodeEditor
        language="promql"
        value={query.promqlExpression || ''}
        onBlur={onExprChange}
        onSave={onExprChange}
        showMiniMap={false}
        showLineNumbers={true}
        height="150px"
        monacoOptions={{ wordWrap: 'on', minimap: { enabled: false } }}
      />
    </div>
  );
};

// ---- Options (collapsed by default) ----
const PromQLOptionsSection = ({ query, onChange }: Props) => {
  const queryType = query.promqlInstant && query.promqlRange ? 'both' : query.promqlInstant ? 'instant' : 'range';
  const onQueryTypeChange = (val: string) => {
    onChange({ ...query, promqlRange: val === 'range' || val === 'both', promqlInstant: val === 'instant' || val === 'both' });
  };

  return (
    <QueryOptionGroup title="Options" collapsedInfo={[
      `Legend: ${query.promqlLegendFormat || 'auto'}`,
      `Min step: ${query.promqlStep || 'auto'}`,
      `Format: ${query.promqlFormat || 'timeseries'}`,
      `Type: ${queryType}`,
    ]}>
      <EditorRow>
        <EditorField label="Legend" tooltip="Series name override. Use {{label_name}} to interpolate.">
          <AutoSizeInput placeholder="auto" defaultValue={query.promqlLegendFormat || ''} onCommitChange={(e) => onChange({ ...query, promqlLegendFormat: e.currentTarget.value })} minWidth={14} />
        </EditorField>
        <EditorField label="Min step" tooltip="Lower limit for the step parameter of range queries.">
          <AutoSizeInput placeholder="auto" defaultValue={query.promqlStep || ''} onCommitChange={(e) => onChange({ ...query, promqlStep: e.currentTarget.value })} minWidth={10} />
        </EditorField>
        <EditorField label="Format">
          <Select value={FORMAT_OPTIONS.find((o) => o.value === (query.promqlFormat || 'timeseries'))} options={FORMAT_OPTIONS} onChange={(v) => onChange({ ...query, promqlFormat: v.value })} width={16} />
        </EditorField>
        <EditorField label="Type">
          <RadioButtonGroup options={QUERY_TYPE_OPTIONS} value={queryType} onChange={onQueryTypeChange} />
        </EditorField>
      </EditorRow>
    </QueryOptionGroup>
  );
};

// ---- Main ----
export const PromQLQueryEditor = ({ query, onChange, datasource }: Props) => {
  const styles = useStyles2(getMainStyles);
  const editorMode = query.metricEditorMode ?? MetricEditorMode.Builder;
  return (
    <div className={styles.wrapper}>
      {editorMode === MetricEditorMode.Builder && <PromQLBuilder query={query} onChange={onChange} datasource={datasource} />}
      {editorMode === MetricEditorMode.Code && <PromQLCodeEditor query={query} onChange={onChange} />}
      <PromQLOptionsSection query={query} onChange={onChange} />
    </div>
  );
};

const getMainStyles = (theme: GrafanaTheme2) => ({
  wrapper: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(0.5), marginTop: theme.spacing(0.5) }),
});

const getCodeStyles = (theme: GrafanaTheme2) => ({
  codeEditorContainer: css({ border: `1px solid ${theme.colors.border.medium}`, borderRadius: theme.shape.radius.default, overflow: 'hidden' }),
});

const getBuilderStyles = (theme: GrafanaTheme2) => ({
  wrapper: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(0.5) }),
});
