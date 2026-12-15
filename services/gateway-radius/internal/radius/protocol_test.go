package radius

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/md5"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"net"
	"testing"
)

func TestPAPAndCHAPVerification(t *testing.T) {
	secret := "k2net-radius-secret-99"
	var reqAuth [16]byte
	_, _ = rand.Read(reqAuth[:])

	// PAP round-trip
	enc := EncryptPAPPassword("super-secret-pppoe-pw", reqAuth, secret)
	plain, err := DecryptPAPPassword(enc, reqAuth, secret)
	if err != nil || plain != "super-secret-pppoe-pw" {
		t.Fatalf("PAP decrypt mismatch: got=%q err=%v", plain, err)
	}

	// CHAP verification
	chapID := byte(7)
	challenge := []byte("0123456789abcdef")
	h := md5.New()
	h.Write([]byte{chapID})
	h.Write([]byte("super-secret-pppoe-pw"))
	h.Write(challenge)
	chapAttr := append([]byte{chapID}, h.Sum(nil)...)
	if !VerifyCHAPPassword(chapAttr, challenge, reqAuth, "super-secret-pppoe-pw") {
		t.Fatal("expected valid CHAP verification")
	}
	if VerifyCHAPPassword(chapAttr, challenge, reqAuth, "wrong-password") {
		t.Fatal("expected invalid CHAP password to fail")
	}
}

func TestCoADisconnectLiveUDPRoundTrip(t *testing.T) {
	secret := "mikrotik-coa-secret"
	pc, err := net.ListenUDP("udp", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1), Port: 0})
	if err != nil {
		t.Fatalf("listen udp failed: %v", err)
	}
	defer pc.Close()

	// Simulated MikroTik BNG replying Disconnect-ACK with RFC 5176 authenticator
	go func() {
		buf := make([]byte, 4096)
		n, remote, err := pc.ReadFromUDP(buf)
		if err != nil {
			return
		}
		pkt, err := ParsePacket(buf[:n])
		if err != nil || pkt.Code != CodeDisconnectRequest {
			return
		}
		ack := &Packet{Code: CodeDisconnectACK, Identifier: pkt.Identifier}
		ack.AddString(AttrReplyMessage, "Session disconnected by BNG")
		_, _ = pc.WriteToUDP(ack.EncodeResponse(pkt.Authenticator, secret), remote)
	}()

	port := pc.LocalAddr().(*net.UDPAddr).Port
	res := SendCoAOrDisconnect(context.Background(), CoARequestParams{
		TargetIP:      "127.0.0.1",
		CoAPort:       port,
		SharedSecret:  secret,
		Action:        "DISCONNECT",
		Username:      "budi01@isp.net",
		AcctSessionID: "8100001a",
	})
	if res.Status != "ACK" {
		t.Fatalf("expected ACK from simulated BNG, got status=%s msg=%s", res.Status, res.ResponseMessage)
	}
}

func TestAESGCMWithAADAndWireGuardKeygen(t *testing.T) {
	masterKey := "fase5-test-encryption-key-with-32-plus-chars-0001"
	aad := "00000000-0000-0000-0000-000000000001"
	keyHash := sha256.Sum256([]byte(masterKey))
	block, _ := aes.NewCipher(keyHash[:])
	gcm, _ := cipher.NewGCM(block)
	iv := make([]byte, 12)
	_, _ = rand.Read(iv)
	ct := gcm.Seal(nil, iv, []byte("mikrotik-shared-secret"), []byte(aad))
	payload := base64.StdEncoding.EncodeToString(append(iv, ct...))

	dec, err := DecryptAESGCMWithAAD(masterKey, payload, aad)
	if err != nil || dec != "mikrotik-shared-secret" {
		t.Fatalf("AES-GCM AAD decrypt failed: dec=%q err=%v", dec, err)
	}
	if _, err := DecryptAESGCMWithAAD(masterKey, payload, "00000000-0000-0000-0000-000000000002"); err == nil {
		t.Fatal("expected AAD mismatch to fail cross-tenant decryption")
	}

	kp, err := GenerateWireGuardKeyPair()
	if err != nil || len(kp.PrivateKey) < 40 || len(kp.PublicKey) < 40 || kp.PrivateKey == kp.PublicKey {
		t.Fatalf("invalid WireGuard X25519 keypair: %+v err=%v", kp, err)
	}
}
