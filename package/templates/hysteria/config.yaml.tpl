listen: {{HYSTERIA_BIND_HOST}}:{{HYSTERIA_PORT}}

{{TLS_ACME_BLOCK}}
{{TLS_FILE_BLOCK}}

auth:
  type: http
  http:
    url: http://127.0.0.1:{{UI_PORT}}/internal/hysteria/auth?access_token={{HYSTERIA_API_SECRET}}
    insecure: {{AUTH_INSECURE}}

{{OBFS_BLOCK}}

bandwidth:
  up: "{{BANDWIDTH_UP}}"
  down: "{{BANDWIDTH_DOWN}}"
  disableLossCompensation: {{DISABLE_LOSS_COMPENSATION}}

ignoreClientBandwidth: {{IGNORE_CLIENT_BANDWIDTH}}

{{CONGESTION_BLOCK}}

trafficStats:
  listen: {{HYSTERIA_API_HOST}}:{{HYSTERIA_API_PORT}}
  secret: "{{HYSTERIA_API_SECRET}}"

{{QUIC_BLOCK}}
