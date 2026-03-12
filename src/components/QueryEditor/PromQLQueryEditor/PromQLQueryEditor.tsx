import { css } from '@emotion/css';
import { useCallback } from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { CodeEditor, InlineField, InlineSwitch, Input, useStyles2 } from '@grafana/ui';

import { CloudWatchPromQLQuery } from '../../../types';

interface Props {
  query: CloudWatchPromQLQuery;
  onChange: (query: CloudWatchPromQLQuery) => void;
}

export const PromQLQueryEditor = ({ query, onChange }: Props) => {
  const styles = useStyles2(getStyles);

  const onExprChange = useCallback(
    (expr: string) => {
      onChange({ ...query, expr });
    },
    [query, onChange]
  );

  return (
    <div className={styles.container}>
      <div className={styles.editorRow}>
        <CodeEditor
          language="promql"
          value={query.expr || ''}
          onBlur={onExprChange}
          onSave={onExprChange}
          showMiniMap={false}
          showLineNumbers={true}
          height="100px"
          monacoOptions={{
            wordWrap: 'on',
            minimap: { enabled: false },
          }}
        />
      </div>
      <div className={styles.optionsRow}>
        <InlineField label="Legend" tooltip="Series name override using {{label_name}} syntax">
          <Input
            placeholder="{{label}}"
            value={query.legendFormat || ''}
            onChange={(e) => onChange({ ...query, legendFormat: e.currentTarget.value })}
            width={24}
          />
        </InlineField>
        <InlineField label="Step" tooltip="Query resolution step width (e.g. 15s, 1m, 5m)">
          <Input
            placeholder="auto"
            value={query.step || ''}
            onChange={(e) => onChange({ ...query, step: e.currentTarget.value })}
            width={12}
          />
        </InlineField>
        <InlineField label="Instant">
          <InlineSwitch
            value={query.instant ?? false}
            onChange={() => onChange({ ...query, instant: !query.instant, range: query.instant })}
          />
        </InlineField>
        <InlineField label="Range">
          <InlineSwitch
            value={query.range ?? true}
            onChange={() => onChange({ ...query, range: !query.range, instant: query.range })}
          />
        </InlineField>
      </div>
    </div>
  );
};

const getStyles = (theme: GrafanaTheme2) => ({
  container: css({
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(1),
  }),
  editorRow: css({
    marginTop: theme.spacing(0.5),
  }),
  optionsRow: css({
    display: 'flex',
    gap: theme.spacing(2),
    alignItems: 'center',
    flexWrap: 'wrap',
  }),
});
