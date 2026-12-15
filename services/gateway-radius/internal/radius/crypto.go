package radius

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
)

// DecryptAESGCMWithAAD matches Spring Boot SecretEncryptionUtil.decryptWithAad:
// key = SHA-256(rawMasterKey), payload = Base64(12-byte IV || ciphertext+tag), AAD = organizationId.
func DecryptAESGCMWithAAD(rawMasterKey, cipherBase64, aad string) (string, error) {
	if cipherBase64 == "" {
		return "", nil
	}
	if rawMasterKey == "" {
		return "", fmt.Errorf("encryption master key is empty")
	}
	keyHash := sha256.Sum256([]byte(rawMasterKey))
	raw, err := base64.StdEncoding.DecodeString(cipherBase64)
	if err != nil {
		return "", fmt.Errorf("invalid base64 ciphertext: %w", err)
	}
	if len(raw) < 12+16 {
		return "", fmt.Errorf("ciphertext payload too short")
	}
	block, err := aes.NewCipher(keyHash[:])
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	iv := raw[:12]
	ct := raw[12:]
	var aadBytes []byte
	if aad != "" {
		aadBytes = []byte(aad)
	}
	plain, err := gcm.Open(nil, iv, ct, aadBytes)
	if err != nil {
		return "", fmt.Errorf("aes-gcm authentication failed: %w", err)
	}
	return string(plain), nil
}

// WireGuardKeyPair represents genuine Curve25519 (X25519) WireGuard keys compatible with RouterOS v7 & Linux wg.
type WireGuardKeyPair struct {
	PrivateKey string `json:"privateKey"`
	PublicKey  string `json:"publicKey"`
}

func GenerateWireGuardKeyPair() (*WireGuardKeyPair, error) {
	priv, err := ecdh.X25519().GenerateKey(rand.Reader)
	if err != nil {
		return nil, fmt.Errorf("failed to generate X25519 keypair: %w", err)
	}
	return &WireGuardKeyPair{
		PrivateKey: base64.StdEncoding.EncodeToString(priv.Bytes()),
		PublicKey:  base64.StdEncoding.EncodeToString(priv.PublicKey().Bytes()),
	}, nil
}
