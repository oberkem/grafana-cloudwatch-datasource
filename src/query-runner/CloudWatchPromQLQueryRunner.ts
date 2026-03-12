import { Observable } from 'rxjs';

import { DataQueryRequest, DataQueryResponse, DataSourceInstanceSettings } from '@grafana/data';
import { TemplateSrv } from '@grafana/runtime';

import { CloudWatchJsonData, CloudWatchPromQLQuery, CloudWatchQuery } from '../types';

import { CloudWatchRequest } from './CloudWatchRequest';

export class CloudWatchPromQLQueryRunner extends CloudWatchRequest {
  constructor(instanceSettings: DataSourceInstanceSettings<CloudWatchJsonData>, templateSrv: TemplateSrv) {
    super(instanceSettings, templateSrv);
  }

  handlePromQLQueries = (
    queries: CloudWatchPromQLQuery[],
    options: DataQueryRequest<CloudWatchQuery>,
    queryFn: (request: DataQueryRequest<CloudWatchQuery>) => Observable<DataQueryResponse>
  ): Observable<DataQueryResponse> => {
    const targets = queries.map((q) => ({
      ...q,
      region: this.templateSrv.replace(this.getActualRegion(q.region)),
      expr: this.templateSrv.replace(q.expr),
      datasource: this.ref,
    }));

    return queryFn({
      ...options,
      requestId: options.requestId + '-promql',
      targets,
    });
  };
}
