#!/bin/sh
# One-shot local fixture. Signing keys stay on tmpfs, outside the project.
set -eu
umask 077
cd /tmp
root() {
    openssl req -x509 -newkey rsa:2048 -nodes -days 2 -keyout "$1.key" -out "$1.crt" -subj "/CN=Local $1" -addext basicConstraints=critical,CA:TRUE 2>/dev/null
}
leaf() {
    issuer="$1"; name="$2"; dest="$3"; usage="$4"; days="$5"
    openssl req -new -newkey rsa:2048 -nodes -keyout "$dest.key" -out leaf.csr -subj "/CN=$name" 2>/dev/null
    printf 'basicConstraints=critical,CA:FALSE\nextendedKeyUsage=%s\nsubjectAltName=DNS:%s\n' "$usage" "$name" > extensions
    openssl x509 -req -in leaf.csr -CA "$issuer.crt" -CAkey "$issuer.key" -CAcreateserial -extfile extensions -days "$days" -out "$dest.crt"
}
root servers
root clients
root replacement
root other
leaf servers sessions-staging.rwaq.app /ingress/server serverAuth 1
leaf servers target-firm-staging.eu.auth0.com /relay/server serverAuth 1
leaf clients worker /worker/worker clientAuth 1
leaf replacement replacement /worker/replacement clientAuth 1
cp replacement.crt /ingress/next.crt
leaf clients expired /worker/expired clientAuth -1
leaf other stranger /worker/other clientAuth 1
cp clients.crt /ingress/
cp servers.crt /worker/
cp servers.crt /trust/
chown -R 1000:1000 /worker /trust /ingress /relay
openssl x509 -checkend 3600 -noout -in /worker/worker.crt
