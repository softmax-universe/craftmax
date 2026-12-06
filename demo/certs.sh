#!/usr/bin/env bash
# Disposable fixture CA only. Never use these identities in production.
set -euo pipefail
DIR="${1:?usage: certs.sh directory}"
mkdir -p "$DIR"; chmod 700 "$DIR"
if [ -f "$DIR/server.p12" ] && openssl x509 -checkend 3600 -noout -in "$DIR/server.pem" >/dev/null 2>&1; then exit 0; fi
rm -f "$DIR/server.p12" "$DIR/trust.p12"
umask 077
python3 -c 'import secrets,sys; open(sys.argv[1],"w").write(secrets.token_urlsafe(32))' "$DIR/password"
openssl req -x509 -newkey rsa:2048 -nodes -keyout "$DIR/ca.key" -out "$DIR/ca.pem" -days 2 -subj '/CN=Craftmax disposable test CA' >/dev/null 2>&1
for name in server client; do
  openssl req -newkey rsa:2048 -nodes -keyout "$DIR/$name.key" -out "$DIR/$name.csr" -subj "/CN=$name" >/dev/null 2>&1
  if [ "$name" = server ]; then
    printf 'subjectAltName=DNS:localhost,IP:127.0.0.1\nextendedKeyUsage=serverAuth\n' > "$DIR/extensions"
  else
    printf 'extendedKeyUsage=clientAuth\n' > "$DIR/extensions"
  fi
  openssl x509 -req -in "$DIR/$name.csr" -CA "$DIR/ca.pem" -CAkey "$DIR/ca.key" -CAcreateserial -out "$DIR/$name.pem" -days 2 -extfile "$DIR/extensions" >/dev/null 2>&1
done
openssl req -x509 -newkey rsa:2048 -nodes -keyout "$DIR/wrong.key" -out "$DIR/wrong.pem" -days 2 -subj '/CN=Untrusted client' >/dev/null 2>&1
KEYTOOL="${JAVA_HOME:?set JAVA_HOME}/bin/keytool"
"$KEYTOOL" -importcert -noprompt -alias ca -file "$DIR/ca.pem" -keystore "$DIR/trust.p12" -storetype PKCS12 -storepass:file "$DIR/password" >/dev/null 2>&1
openssl pkcs12 -export -inkey "$DIR/server.key" -in "$DIR/server.pem" -certfile "$DIR/ca.pem" -out "$DIR/server.p12" -passout "file:$DIR/password" >/dev/null 2>&1
rm -f "$DIR/extensions" "$DIR/"*.csr "$DIR/ca.srl"
