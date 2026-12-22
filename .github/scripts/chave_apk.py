#!/usr/bin/env python3
"""
Chave PERMANENTE de assinatura dos APKs (Um Só Corpo e Meu Retorno).

Por que existe: o Android só instala uma versão nova "por cima" (sem desinstalar) se ela for
assinada pela MESMA chave da versão instalada. Até 12/2026 cada compilação no GitHub saía com
uma chave diferente, então toda atualização dava "conflito com um pacote já existente".

Como funciona: a chave é calculada sempre igual a partir do secret APK_UM_SO_CORPO do GitHub
(Settings > Secrets and variables > Actions). Só quem tem esse segredo consegue assinar um APK
que o Android aceite como atualização. A chave existe só durante a compilação, na pasta
temporária da máquina do GitHub, e nunca vai para o repositório nem para o APK.

Uso: python3 chave_apk.py <pasta_de_saida>   (lê APK_UM_SO_CORPO do ambiente)
Gera <pasta>/chave.pk8 (chave privada) e <pasta>/cert.pem (certificado) para o apksigner.
"""
import datetime, hashlib, hmac, os, sys

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID

semente = os.environ.get('APK_UM_SO_CORPO', '').strip().encode('utf-8')
if len(semente) < 24:
    sys.exit('Falta o secret APK_UM_SO_CORPO (ou ele tem menos de 24 caracteres). '
             'Crie em Settings > Secrets and variables > Actions > New repository secret.')

# scrypt deixa lento tentar adivinhar a frase a partir do certificado público
mestre = hashlib.scrypt(semente, salt=b'um-so-corpo/apk/v1', n=2 ** 15, r=8, p=1, maxmem=256 * 1024 * 1024, dklen=64)


class Fluxo:
    """Gerador determinístico de bytes (HMAC-SHA256 em contador)."""
    def __init__(self, rotulo):
        self.k = hmac.new(mestre, rotulo, hashlib.sha256).digest()
        self.n = 0

    def bytes(self, qtd):
        out = b''
        while len(out) < qtd:
            self.n += 1
            out += hmac.new(self.k, self.n.to_bytes(8, 'big'), hashlib.sha256).digest()
        return out[:qtd]

    def inteiro(self, bits):
        return int.from_bytes(self.bytes((bits + 7) // 8), 'big') >> ((8 - bits % 8) % 8)


PEQUENOS = [p for p in range(3, 2000, 2) if all(p % d for d in range(3, int(p ** 0.5) + 1, 2))]


def eh_primo(n, fluxo, rodadas=48):
    for p in PEQUENOS:
        if n % p == 0:
            return n == p
    d, s = n - 1, 0
    while d % 2 == 0:
        d //= 2
        s += 1
    for _ in range(rodadas):
        a = 2 + fluxo.inteiro(n.bit_length()) % (n - 3)
        x = pow(a, d, n)
        if x in (1, n - 1):
            continue
        for _ in range(s - 1):
            x = pow(x, 2, n)
            if x == n - 1:
                break
        else:
            return False
    return True


def primo(bits, rotulo, e=65537):
    f = Fluxo(rotulo)
    while True:
        c = f.inteiro(bits) | (3 << (bits - 2)) | 1   # 2 bits altos ligados: n fica com 3072 bits
        if eh_primo(c, f) and (c - 1) % e != 0:
            return c


e = 65537
p = primo(1536, b'p')
q = primo(1536, b'q')
if p == q:
    sys.exit('erro inesperado: p == q')
if p < q:
    p, q = q, p
n = p * q
d = pow(e, -1, (p - 1) * (q - 1))
chave = rsa.RSAPrivateNumbers(p, q, d, d % (p - 1), d % (q - 1), pow(q, -1, p),
                              rsa.RSAPublicNumbers(e, n)).private_key()

# certificado com todos os campos fixos: assinatura RSA PKCS#1 v1.5 é determinística,
# então o certificado sai idêntico (byte a byte) em toda compilação
nome = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, 'Um So Corpo'),
                  x509.NameAttribute(NameOID.ORGANIZATION_NAME, 'Um So Corpo'),
                  x509.NameAttribute(NameOID.COUNTRY_NAME, 'BR')])
serie = int.from_bytes(Fluxo(b'serie').bytes(16), 'big') >> 2 | 1
utc = datetime.timezone.utc
cert = (x509.CertificateBuilder()
        .subject_name(nome).issuer_name(nome).public_key(chave.public_key())
        .serial_number(serie)
        .not_valid_before(datetime.datetime(2026, 12, 1, tzinfo=utc))
        .not_valid_after(datetime.datetime(2076, 12, 1, tzinfo=utc))
        .sign(chave, hashes.SHA256()))

pasta = sys.argv[1] if len(sys.argv) > 1 else '.'
os.makedirs(pasta, exist_ok=True)
with open(os.path.join(pasta, 'chave.pk8'), 'wb') as f:
    f.write(chave.private_bytes(serialization.Encoding.DER, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
os.chmod(os.path.join(pasta, 'chave.pk8'), 0o600)
with open(os.path.join(pasta, 'cert.pem'), 'wb') as f:
    f.write(cert.public_bytes(serialization.Encoding.PEM))
print('Certificado SHA-256:', hashlib.sha256(cert.public_bytes(serialization.Encoding.DER)).hexdigest())
