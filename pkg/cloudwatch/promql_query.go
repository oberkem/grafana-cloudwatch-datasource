package cloudwatch

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/grafana/grafana-plugin-sdk-go/backend"
	"github.com/grafana/grafana-plugin-sdk-go/data"
)

type promQLQuery struct {
	RefID              string `json:"refId"`
	PromqlExpression   string `json:"promqlExpression"`
	PromqlRange        bool   `json:"promqlRange"`
	PromqlInstant      bool   `json:"promqlInstant"`
	PromqlLegendFormat string `json:"promqlLegendFormat"`
	PromqlStep         string `json:"promqlStep"`
	Region             string `json:"region"`
}

// prometheusResponse models the JSON returned by Prometheus-compatible APIs.
type prometheusResponse struct {
	Status string         `json:"status"`
	Data   prometheusData `json:"data"`
	Error  string         `json:"error,omitempty"`
}

type prometheusData struct {
	ResultType string             `json:"resultType"`
	Result     []prometheusResult `json:"result"`
}

type prometheusResult struct {
	Metric map[string]string `json:"metric"`
	Value  []interface{}     `json:"value,omitempty"`  // instant: [timestamp, value]
	Values [][]interface{}   `json:"values,omitempty"` // range: [[ts, val], ...]
}

func (ds *DataSource) executePromQLQuery(ctx context.Context, req *backend.QueryDataRequest) (*backend.QueryDataResponse, error) {
	resp := backend.NewQueryDataResponse()

	for _, q := range req.Queries {
		var pq promQLQuery
		if err := json.Unmarshal(q.JSON, &pq); err != nil {
			resp.Responses[q.RefID] = backend.ErrDataResponse(backend.StatusBadRequest, fmt.Sprintf("unmarshal PromQL query: %v", err))
			continue
		}
		pq.RefID = q.RefID

		result, err := ds.runPromQLQuery(ctx, pq, q.TimeRange)
		if err != nil {
			resp.Responses[q.RefID] = backend.ErrDataResponse(backend.StatusInternal, err.Error())
			continue
		}
		resp.Responses[q.RefID] = *result
	}

	return resp, nil
}

func (ds *DataSource) runPromQLQuery(ctx context.Context, pq promQLQuery, tr backend.TimeRange) (*backend.DataResponse, error) {
	if pq.PromqlExpression == "" {
		return &backend.DataResponse{}, nil
	}

	pq.PromqlExpression = quoteSpecialLabelNames(pq.PromqlExpression)

	region := pq.Region
	if region == "" || region == "default" {
		region = ds.Settings.Region
	}

	endpoint := ds.getPromQLEndpoint(region)

	var reqURL string
	var body url.Values

	if pq.PromqlInstant {
		reqURL = endpoint + "/api/v1/query"
		body = url.Values{
			"query": {pq.PromqlExpression},
			"time":  {formatPrometheusTime(tr.To)},
		}
	} else {
		reqURL = endpoint + "/api/v1/query_range"
		step := pq.PromqlStep
		if step == "" {
			step = strconv.FormatInt(int64(tr.Duration().Seconds()/250), 10) + "s"
		}
		body = url.Values{
			"query": {pq.PromqlExpression},
			"start": {formatPrometheusTime(tr.From)},
			"end":   {formatPrometheusTime(tr.To)},
			"step":  {step},
		}
	}

	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, reqURL, strings.NewReader(body.Encode()))
	if err != nil {
		return nil, fmt.Errorf("create request: %w", err)
	}
	httpReq.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	httpClient, err := ds.getSignedHTTPClient(ctx, region)
	if err != nil {
		return nil, fmt.Errorf("create signed client: %w", err)
	}

	httpResp, err := httpClient.Do(httpReq)
	if err != nil {
		return nil, fmt.Errorf("execute request: %w", err)
	}
	defer httpResp.Body.Close()

	respBody, err := io.ReadAll(httpResp.Body)
	if err != nil {
		return nil, fmt.Errorf("read response: %w", err)
	}

	ds.logger.Debug("PromQL query response", "status", httpResp.StatusCode, "bodyLen", len(respBody), "url", reqURL)

	if httpResp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("prometheus API returned %d: %s", httpResp.StatusCode, string(respBody))
	}

	var promResp prometheusResponse
	if err := json.Unmarshal(respBody, &promResp); err != nil {
		return nil, fmt.Errorf("unmarshal response: %w", err)
	}

	if promResp.Status != "success" {
		return nil, fmt.Errorf("prometheus error: %s", promResp.Error)
	}

	frames, err := convertPromResultToFrames(promResp.Data, pq)
	if err != nil {
		return nil, err
	}

	return &backend.DataResponse{Frames: frames}, nil
}

func (ds *DataSource) getPromQLEndpoint(region string) string {
	if ds.Settings.Endpoint != "" {
		return strings.TrimRight(ds.Settings.Endpoint, "/")
	}
	if ep := os.Getenv("CW_PROMQL_ENDPOINT"); ep != "" {
		return strings.TrimRight(ep, "/")
	}
	return fmt.Sprintf("https://granite.%s.api.aws", region)
}

func (ds *DataSource) getSignedHTTPClient(ctx context.Context, region string) (*http.Client, error) {
	cfg, err := ds.newAWSConfig(ctx, region)
	if err != nil {
		return nil, err
	}

	client := &http.Client{
		Transport: &sigV4Transport{
			cfg:    cfg,
			region: region,
		},
	}
	return client, nil
}

func formatPrometheusTime(t time.Time) string {
	return strconv.FormatFloat(float64(t.UnixNano())/1e9, 'f', 3, 64)
}

func convertPromResultToFrames(d prometheusData, pq promQLQuery) (data.Frames, error) {
	var frames data.Frames

	for _, result := range d.Result {
		labels := result.Metric
		displayName := formatLegend(labels, pq.PromqlLegendFormat)

		if d.ResultType == "matrix" {
			timeField := data.NewFieldFromFieldType(data.FieldTypeTime, len(result.Values))
			timeField.Name = "Time"
			valueField := data.NewFieldFromFieldType(data.FieldTypeNullableFloat64, len(result.Values))
			valueField.Name = "Value"
			valueField.Labels = labels
			if displayName != "" {
				valueField.Config = &data.FieldConfig{DisplayNameFromDS: displayName}
			}

			for i, pair := range result.Values {
				ts, val, err := parsePromPair(pair)
				if err != nil {
					return nil, err
				}
				timeField.Set(i, time.Unix(0, int64(ts*1e9)))
				valueField.Set(i, val)
			}

			frame := data.NewFrame("", timeField, valueField)
			frame.Meta = &data.FrameMeta{PreferredVisualization: data.VisTypeGraph}
			frames = append(frames, frame)
		} else if d.ResultType == "vector" {
			ts, val, err := parsePromPair(result.Value)
			if err != nil {
				return nil, err
			}
			timeField := data.NewFieldFromFieldType(data.FieldTypeTime, 1)
			timeField.Name = "Time"
			timeField.Set(0, time.Unix(0, int64(ts*1e9)))

			valueField := data.NewFieldFromFieldType(data.FieldTypeNullableFloat64, 1)
			valueField.Name = "Value"
			valueField.Labels = labels
			if displayName != "" {
				valueField.Config = &data.FieldConfig{DisplayNameFromDS: displayName}
			}
			valueField.Set(0, val)

			frame := data.NewFrame("", timeField, valueField)
			frames = append(frames, frame)
		}
	}

	return frames, nil
}

func parsePromPair(pair []interface{}) (float64, *float64, error) {
	if len(pair) != 2 {
		return 0, nil, fmt.Errorf("unexpected pair length: %d", len(pair))
	}
	ts, ok := pair[0].(float64)
	if !ok {
		return 0, nil, fmt.Errorf("unexpected timestamp type")
	}
	valStr, ok := pair[1].(string)
	if !ok {
		return 0, nil, fmt.Errorf("unexpected value type")
	}
	if valStr == "NaN" || valStr == "+Inf" || valStr == "-Inf" {
		return ts, nil, nil
	}
	val, err := strconv.ParseFloat(valStr, 64)
	if err != nil {
		return 0, nil, fmt.Errorf("parse value %q: %w", valStr, err)
	}
	return ts, &val, nil
}

// quoteSpecialLabelNames finds unquoted label identifiers that contain characters
// not allowed in standard PromQL identifiers (dots, @, etc.) and wraps them in
// double quotes. Already-quoted strings are left untouched.
func quoteSpecialLabelNames(expr string) string {
	needsQuote := regexp.MustCompile(`^@?[a-zA-Z_][a-zA-Z0-9_.@/:-]*[.@/][a-zA-Z0-9_.@/:-]*$`)
	stdIdent := regexp.MustCompile(`^[a-zA-Z_:][a-zA-Z0-9_:]*$`)

	var result strings.Builder
	i := 0
	for i < len(expr) {
		c := expr[i]
		// Skip double-quoted strings
		if c == '"' {
			j := i + 1
			for j < len(expr) {
				if expr[j] == '\\' {
					j += 2
					continue
				}
				if expr[j] == '"' {
					j++
					break
				}
				j++
			}
			result.WriteString(expr[i:j])
			i = j
			continue
		}
		// Skip single-quoted strings
		if c == '\'' {
			j := i + 1
			for j < len(expr) && expr[j] != '\'' {
				j++
			}
			if j < len(expr) {
				j++
			}
			result.WriteString(expr[i:j])
			i = j
			continue
		}
		// Try to match an identifier starting with @ or letter/_
		if c == '@' || (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c == '_' {
			j := i
			for j < len(expr) {
				ch := expr[j]
				if (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9') || ch == '_' || ch == '.' || ch == '@' || ch == ':' || ch == '/' || ch == '-' {
					j++
				} else {
					break
				}
			}
			ident := expr[i:j]
			if !stdIdent.MatchString(ident) && needsQuote.MatchString(ident) {
				result.WriteByte('"')
				result.WriteString(ident)
				result.WriteByte('"')
			} else {
				result.WriteString(ident)
			}
			i = j
			continue
		}
		result.WriteByte(c)
		i++
	}
	return result.String()
}

func formatLegend(labels map[string]string, legendFormat string) string {
	if legendFormat == "" || legendFormat == "{{}}"{
		// Build default: {label1="val1", label2="val2"}
		if len(labels) == 0 {
			return "{}"
		}
		parts := make([]string, 0, len(labels))
		for k, v := range labels {
			parts = append(parts, fmt.Sprintf(`%s="%s"`, k, v))
		}
		return "{" + strings.Join(parts, ", ") + "}"
	}
	result := legendFormat
	for k, v := range labels {
		result = strings.ReplaceAll(result, "{{"+k+"}}", v)
	}
	return result
}

// handlePromAPIProxy forwards /api/v1/* resource requests to the CloudWatch Prometheus endpoint.
// Paths like /api/v1/labels, /api/v1/label/__name__/values, /api/v1/metadata are proxied
// with SigV4 signing. Unknown or failing paths return empty valid Prometheus responses.
func (ds *DataSource) handlePromAPIProxy(rw http.ResponseWriter, req *http.Request) {
	region := req.URL.Query().Get("region")
	if region == "" || region == "default" {
		region = ds.Settings.Region
	}

	endpoint := ds.getPromQLEndpoint(region)
	targetURL := endpoint + req.URL.Path
	if req.URL.RawQuery != "" {
		targetURL += "?" + req.URL.RawQuery
	}

	ds.logger.Debug("PromAPI proxy", "path", req.URL.Path, "targetURL", targetURL, "region", region)

	proxyReq, err := http.NewRequestWithContext(req.Context(), http.MethodGet, targetURL, nil)
	if err != nil {
		ds.logger.Error("PromAPI proxy: create request failed", "error", err)
		writePromEmpty(rw)
		return
	}

	client, err := ds.getSignedHTTPClient(req.Context(), region)
	if err != nil {
		ds.logger.Error("PromAPI proxy: signed client failed", "error", err)
		writePromEmpty(rw)
		return
	}

	resp, err := client.Do(proxyReq)
	if err != nil {
		ds.logger.Error("PromAPI proxy: request failed", "error", err)
		writePromEmpty(rw)
		return
	}
	defer resp.Body.Close()

	body, _ := io.ReadAll(resp.Body)

	if resp.StatusCode != http.StatusOK {
		ds.logger.Error("PromAPI proxy: upstream error", "status", resp.StatusCode, "body", string(body))
		writePromEmpty(rw)
		return
	}

	ds.logger.Debug("PromAPI proxy: success", "path", req.URL.Path, "bodyLen", len(body))
	rw.Header().Set("Content-Type", "application/json")
	rw.WriteHeader(http.StatusOK)
	rw.Write(body)
}

func writePromEmpty(rw http.ResponseWriter) {
	rw.Header().Set("Content-Type", "application/json")
	rw.WriteHeader(http.StatusOK)
	rw.Write([]byte(`{"status":"success","data":[]}`))
}
