package cloudwatch

import (
	"crypto/sha256"
	"encoding/hex"
	"io"
	"net/http"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	v4 "github.com/aws/aws-sdk-go-v2/aws/signer/v4"
)

// sigV4Transport is an http.RoundTripper that signs requests with SigV4 for the monitoring service.
type sigV4Transport struct {
	cfg    aws.Config
	region string
}

func (t *sigV4Transport) RoundTrip(req *http.Request) (*http.Response, error) {
	signer := v4.NewSigner()

	creds, err := t.cfg.Credentials.Retrieve(req.Context())
	if err != nil {
		return nil, err
	}

	payloadHash, err := hashPayload(req)
	if err != nil {
		return nil, err
	}

	err = signer.SignHTTP(req.Context(), creds, req, payloadHash, "monitoring", t.region, time.Now().UTC())
	if err != nil {
		return nil, err
	}

	return http.DefaultTransport.RoundTrip(req)
}

func hashPayload(req *http.Request) (string, error) {
	if req.Body == nil || req.GetBody == nil {
		return "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", nil
	}
	body, err := req.GetBody()
	if err != nil {
		return "", err
	}
	h := sha256.New()
	if _, err := io.Copy(h, body); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}
