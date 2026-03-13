import { css } from '@emotion/css';
import type * as monacoType from 'monaco-editor/esm/vs/editor/editor.api';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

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
import { getBackendSrv } from '@grafana/runtime';
import { AutoSizeInput, CodeEditor, Icon, Monaco, RadioButtonGroup, Select, useStyles2 } from '@grafana/ui';

import promqlLanguageDefinition from '../../../language/promql/definition';
import { PromQLCompletionItemProvider } from '../../../language/promql/completionItemProvider';
import { registerLanguage } from '../../../language/monarch/register';
import { CloudWatchMetricsQuery, MetricEditorMode } from '../../../types';
import { MetricsBrowser } from './MetricsBrowser';
import { promqlModeller } from './PromQLQueryModeller';

async function fetchPromResource(datasource: DataSourceApi | undefined, path: string): Promise<any> {
  if (!datasource) { return []; }
  const uid = (datasource as any).uid || (datasource as any).instanceSettings?.uid;
  if (!uid) { return []; }
  try {
    const json = await getBackendSrv().get(`/api/datasources/uid/${uid}/resources${path}`);
    return json?.data ?? [];
  } catch {
    return [];
  }
}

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
  // Handle {__name__="metric.name", ...} syntax (no metric prefix)
  const braceOnly = expr.trim().match(/^\{([^}]*)\}$/);
  if (braceOnly) {
    const labels: QueryBuilderLabelFilter[] = [];
    const re = /(?:"([^"]+)"|([a-zA-Z_][a-zA-Z0-9_.]*))\s*(=~|!~|!=|=)\s*"([^"]*)"/g;
    let match;
    let metric = '';
    while ((match = re.exec(braceOnly[1])) !== null) {
      const name = match[1] || match[2];
      if (name === '__name__' && match[3] === '=') {
        metric = match[4];
      } else {
        labels.push({ label: name, op: match[3], value: match[4] });
      }
    }
    return { metric, labels, operations: [] };
  }
  const m = expr.trim().match(/^([a-zA-Z_:][a-zA-Z0-9_:]*)\s*(\{[^}]*\})?/);
  if (!m) { return defaults; }
  const labels: QueryBuilderLabelFilter[] = [];
  if (m[2]) {
    const re = /(?:"([^"]+)"|([a-zA-Z_][a-zA-Z0-9_.]*))\s*(=~|!~|!=|=)\s*"([^"]*)"/g;
    let match;
    while ((match = re.exec(m[2])) !== null) {
      labels.push({ label: match[1] || match[2], op: match[3], value: match[4] });
    }
  }
  return { metric: m[1] || '', labels, operations: [] };
}

function renderLabelFilter(
  labelNames: Array<SelectableValue<string>>,
  loadLabelValues: (label: string) => Promise<Array<SelectableValue<string>>>,
) {
  return function LabelFilterRow(
    item: Partial<QueryBuilderLabelFilter>,
    onChange: (item: QueryBuilderLabelFilter) => void,
    onDelete: () => void
  ) {
    return <LabelFilterItem item={item} onChange={onChange} onDelete={onDelete} labelNames={labelNames} loadLabelValues={loadLabelValues} />;
  };
}

function LabelFilterItem({ item, onChange, onDelete, labelNames, loadLabelValues }: {
  item: Partial<QueryBuilderLabelFilter>;
  onChange: (item: QueryBuilderLabelFilter) => void;
  onDelete: () => void;
  labelNames: Array<SelectableValue<string>>;
  loadLabelValues: (label: string) => Promise<Array<SelectableValue<string>>>;
}) {
  const [valueOptions, setValueOptions] = useState<Array<SelectableValue<string>>>([]);
  const [loadingValues, setLoadingValues] = useState(false);

  const onOpenValues = useCallback(async () => {
    if (!item.label) { return; }
    setLoadingValues(true);
    const opts = await loadLabelValues(item.label);
    setValueOptions(opts);
    setLoadingValues(false);
  }, [item.label, loadLabelValues]);

  return (
    <InputGroup>
      <Select value={item.label ? { label: item.label, value: item.label } : null} options={labelNames} allowCustomValue
        onChange={(v) => onChange({ label: v.value ?? '', op: item.op ?? '=', value: item.value ?? '' })}
        onCreateOption={(v) => onChange({ label: v, op: item.op ?? '=', value: item.value ?? '' })}
        placeholder="Select label" width={16} />
      <Select value={OPERATOR_OPTIONS.find((o) => o.value === (item.op ?? '='))} options={OPERATOR_OPTIONS}
        onChange={(v) => onChange({ label: item.label ?? '', op: v.value ?? '=', value: item.value ?? '' })} width={7} />
      <Select value={item.value ? { label: item.value, value: item.value } : null} options={valueOptions} allowCustomValue
        isLoading={loadingValues} onOpenMenu={onOpenValues}
        onChange={(v) => onChange({ label: item.label ?? '', op: item.op ?? '=', value: v.value ?? '' })}
        onCreateOption={(v) => onChange({ label: item.label ?? '', op: item.op ?? '=', value: v })}
        placeholder="Select value" width={16} />
      <AccessoryButton aria-label="remove" icon="times" variant="secondary" onClick={onDelete} />
    </InputGroup>
  );
}

// ---- Builder Mode ----
const PromQLBuilder = ({ query, onChange, datasource }: Props) => {
  const styles = useStyles2(getBuilderStyles);
  const [metricOptions, setMetricOptions] = useState<Array<SelectableValue<string>>>([]);
  const [labelNames, setLabelNames] = useState<Array<SelectableValue<string>>>([]);
  const [loadingMetrics, setLoadingMetrics] = useState(false);

  useEffect(() => {
    fetchPromResource(datasource, '/api/v1/label/__name__/values').then((names: string[]) => {
      setMetricOptions((names || []).map((n) => ({ label: n, value: n })));
    });
    fetchPromResource(datasource, '/api/v1/labels').then((names: string[]) => {
      setLabelNames((names || []).filter((n) => n !== '__name__').map((n) => ({ label: n, value: n })));
    });
  }, [datasource]);

  const loadLabelValues = useCallback(async (label: string): Promise<Array<SelectableValue<string>>> => {
    const values: string[] = await fetchPromResource(datasource, `/api/v1/label/${encodeURIComponent(label)}/values`);
    return (values || []).map((v) => ({ label: v, value: v }));
  }, [datasource]);

  const visualQuery = useMemo<PromVisualQuery>(() => {
    if (query.promqlVisualQuery) { return query.promqlVisualQuery as unknown as PromVisualQuery; }
    return parseToVisual(query.promqlExpression || '');
  }, [query.promqlVisualQuery, query.promqlExpression]);

  const updateQuery = useCallback((updated: PromVisualQuery) => {
    const expr = promqlModeller.renderQuery(updated);
    onChange({ ...query, promqlExpression: expr, promqlVisualQuery: updated as any });
  }, [query, onChange]);

  const onLabelsChange = useCallback((newItems: Array<Partial<QueryBuilderLabelFilter>>) => {
    const labels = newItems.map((item): QueryBuilderLabelFilter => ({
      label: item.label ?? '', op: item.op ?? '=', value: item.value ?? '',
    }));
    updateQuery({ ...visualQuery, labels });
  }, [visualQuery, updateQuery]);

  const generatedExpr = promqlModeller.renderQuery(visualQuery);

  return (
    <div className={styles.wrapper}>
      <EditorRow>
        <EditorField label="Metric">
          <Select
            value={visualQuery.metric ? { label: visualQuery.metric, value: visualQuery.metric } : null}
            options={metricOptions} onChange={(v) => updateQuery({ ...visualQuery, metric: v?.value || '' })}
            allowCustomValue placeholder="Select metric" width={25} isClearable isLoading={loadingMetrics}
            onOpenMenu={() => {
              if (metricOptions.length === 0) {
                setLoadingMetrics(true);
                fetchPromResource(datasource, '/api/v1/label/__name__/values').then((names: string[]) => {
                  setMetricOptions((names || []).map((n) => ({ label: n, value: n })));
                  setLoadingMetrics(false);
                });
              }
            }}
            onCreateOption={(v) => updateQuery({ ...visualQuery, metric: v })}
            formatCreateLabel={(v) => `Use: ${v}`}
          />
        </EditorField>
        <EditorField label="Label filters">
          <EditorList items={visualQuery.labels} onChange={onLabelsChange}
            renderItem={renderLabelFilter(labelNames, loadLabelValues)} />
        </EditorField>
      </EditorRow>
      <OperationsEditorRow>
        <OperationList queryModeller={promqlModeller} query={visualQuery}
          onChange={(q: PromVisualQuery) => updateQuery(q)} onRunQuery={() => {}}
          datasource={datasource as DataSourceApi} />
      </OperationsEditorRow>
      {generatedExpr && <RawQuery query={generatedExpr} language={{ grammar: promqlGrammar as any, name: 'promql' }} />}
    </div>
  );
};

// ---- Code Mode ----
const EDITOR_HEIGHT_OFFSET = 2;
const promqlCompletionProvider = new PromQLCompletionItemProvider();

const PromQLCodeEditor = ({ query, onChange, datasource }: Props) => {
  const styles = useStyles2(getCodeStyles);
  const containerRef = useRef<HTMLDivElement>(null);
  const [browserVisible, setBrowserVisible] = useState(false);

  const onExprChange = useCallback((expr: string) => {
    if (expr !== query.promqlExpression) {
      onChange({ ...query, promqlExpression: expr });
    }
  }, [query, onChange]);

  const onEditorMount = useCallback(
    (editor: monacoType.editor.IStandaloneCodeEditor, monaco: Monaco) => {
      // Auto-resize to content
      const updateHeight = () => {
        const container = containerRef.current;
        if (container) {
          const contentHeight = editor.getContentHeight();
          container.style.height = `${contentHeight + EDITOR_HEIGHT_OFFSET}px`;
          editor.layout({ width: container.clientWidth, height: contentHeight });
        }
      };
      editor.onDidContentSizeChange(updateHeight);
      updateHeight();

      editor.addCommand(monaco.KeyMod.Shift | monaco.KeyCode.Enter, () => {
        onExprChange(editor.getValue());
      });
    },
    [onExprChange]
  );

  const onBrowserInsert = useCallback((selector: string) => {
    onChange({ ...query, promqlExpression: selector });
    setBrowserVisible(false);
  }, [query, onChange]);

  return (
    <div>
      <div className={styles.row}>
        <button type="button" className={styles.browserButton} onClick={() => setBrowserVisible(!browserVisible)}>
          Metrics browser
          <Icon name={browserVisible ? 'angle-down' : 'angle-right'} />
        </button>
        <div className={styles.editorWrapper} ref={containerRef}>
          <CodeEditor
            language={promqlLanguageDefinition.id}
            value={query.promqlExpression || ''}
            onBlur={onExprChange}
            onSave={onExprChange}
            showMiniMap={false}
            showLineNumbers={false}
            height="100%"
            monacoOptions={{
              wordWrap: 'on',
              minimap: { enabled: false },
              scrollBeyondLastLine: false,
              overviewRulerBorder: false,
              overviewRulerLanes: 0,
              folding: false,
              lineDecorationsWidth: 8,
              fontSize: 14,
              renderLineHighlight: 'none',
              scrollbar: { vertical: 'hidden', verticalScrollbarSize: 8, horizontal: 'hidden', horizontalScrollbarSize: 0 },
              padding: { top: 4, bottom: 5 },
            }}
            onBeforeEditorMount={(monaco: Monaco) =>
              registerLanguage(monaco, promqlLanguageDefinition, promqlCompletionProvider)
            }
            onEditorDidMount={onEditorMount}
          />
        </div>
      </div>
      {browserVisible && (
        <MetricsBrowser datasource={datasource} onInsert={onBrowserInsert} onClose={() => setBrowserVisible(false)} />
      )}
    </div>
  );
};

// ---- Options ----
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
      {editorMode === MetricEditorMode.Code && <PromQLCodeEditor query={query} onChange={onChange} datasource={datasource} />}
      <PromQLOptionsSection query={query} onChange={onChange} />
    </div>
  );
};

const getMainStyles = (theme: GrafanaTheme2) => ({
  wrapper: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(0.5), marginTop: theme.spacing(0.5) }),
});

const getCodeStyles = (theme: GrafanaTheme2) => ({
  row: css({ display: 'flex', alignItems: 'stretch', gap: 0 }),
  browserButton: css({
    display: 'flex', alignItems: 'center', gap: theme.spacing(0.5),
    padding: `0 ${theme.spacing(1)}`,
    background: theme.colors.background.secondary,
    border: `1px solid ${theme.components.input.borderColor}`,
    borderRight: 'none',
    borderRadius: `${theme.shape.radius.default} 0 0 ${theme.shape.radius.default}`,
    cursor: 'pointer',
    fontSize: theme.typography.size.sm,
    fontWeight: theme.typography.fontWeightMedium,
    color: theme.colors.text.secondary,
    whiteSpace: 'nowrap',
    '&:hover': { color: theme.colors.text.primary },
  }),
  editorWrapper: css({
    flex: 1,
    minHeight: '32px',
    border: `1px solid ${theme.components.input.borderColor}`,
    borderRadius: `0 ${theme.shape.radius.default} ${theme.shape.radius.default} 0`,
  }),
});

const getBuilderStyles = (theme: GrafanaTheme2) => ({
  wrapper: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(0.5) }),
});
