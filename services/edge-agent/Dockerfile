FROM golang:1.25-alpine AS builder
WORKDIR /src
COPY go.mod ./
COPY cmd ./cmd
COPY internal ./internal
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/k2net-edge-agent ./cmd

FROM alpine:3.21
RUN apk add --no-cache ca-certificates wireguard-tools iproute2 \
    && addgroup -g 10001 -S edge \
    && adduser -u 10001 -S -G edge edge
USER 10001:10001
COPY --from=builder /out/k2net-edge-agent /usr/local/bin/k2net-edge-agent
ENTRYPOINT ["/usr/local/bin/k2net-edge-agent"]
