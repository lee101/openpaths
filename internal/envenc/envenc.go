// Package envenc decrypts OpenSSL AES-256-CBC + PBKDF2-SHA256 (.env.enc) files
// purely in Go stdlib and loads them into process environment variables.
package envenc

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/binary"
	"errors"
	"fmt"
	"log"
	"os"
	"os/user"
	"path/filepath"
	"strings"
)

const (
	pbkdf2Iterations = 200000
	opensslMagic     = "Salted__"
)

func pbkdf2SHA256(password, salt []byte, iter, keyLen int) []byte {
	hashLen := sha256.Size
	numBlocks := (keyLen + hashLen - 1) / hashLen
	dk := make([]byte, 0, numBlocks*hashLen)
	var blockBuf [4]byte
	for block := 1; block <= numBlocks; block++ {
		prf := hmac.New(sha256.New, password)
		prf.Write(salt)
		binary.BigEndian.PutUint32(blockBuf[:], uint32(block))
		prf.Write(blockBuf[:])
		u := prf.Sum(nil)
		t := make([]byte, len(u))
		copy(t, u)
		for i := 1; i < iter; i++ {
			prf.Reset()
			prf.Write(u)
			u = prf.Sum(u[:0])
			for j := range t {
				t[j] ^= u[j]
			}
		}
		dk = append(dk, t...)
	}
	return dk[:keyLen]
}

// DecryptBytes decrypts OpenSSL Salted__ AES-256-CBC + PBKDF2-SHA256 ciphertext.
func DecryptBytes(ciphertext []byte, password string) ([]byte, error) {
	if password == "" {
		return nil, errors.New("empty password")
	}
	if len(ciphertext) < 16+aes.BlockSize || string(ciphertext[:8]) != opensslMagic {
		return nil, errors.New("invalid openssl salted ciphertext header")
	}
	salt := ciphertext[8:16]
	enc := ciphertext[16:]
	if len(enc)%aes.BlockSize != 0 {
		return nil, errors.New("ciphertext is not block-aligned")
	}

	keyIV := pbkdf2SHA256([]byte(password), salt, pbkdf2Iterations, 48)
	key, iv := keyIV[:32], keyIV[32:48]

	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	plain := make([]byte, len(enc))
	cipher.NewCBCDecrypter(block, iv).CryptBlocks(plain, enc)

	pad := int(plain[len(plain)-1])
	if pad <= 0 || pad > aes.BlockSize || pad > len(plain) {
		return nil, errors.New("decryption failed: invalid padding")
	}
	for _, b := range plain[len(plain)-pad:] {
		if int(b) != pad {
			return nil, errors.New("decryption failed: invalid padding")
		}
	}
	return plain[:len(plain)-pad], nil
}

func resolvePassword() string {
	if pw := strings.TrimSpace(os.Getenv("ENV_ENC_PASSWORD")); pw != "" {
		return pw
	}
	var candidates []string
	if home, err := os.UserHomeDir(); err == nil && home != "" {
		candidates = append(candidates, filepath.Join(home, ".secretbashrc"))
	}
	if u, err := user.Current(); err == nil && u.HomeDir != "" {
		candidates = append(candidates, filepath.Join(u.HomeDir, ".secretbashrc"))
	}
	for _, rc := range candidates {
		data, err := os.ReadFile(rc)
		if err != nil {
			continue
		}
		for _, raw := range strings.Split(string(data), "\n") {
			line := strings.TrimSpace(raw)
			if strings.HasPrefix(line, "export ") {
				line = strings.TrimSpace(strings.TrimPrefix(line, "export "))
			}
			if strings.HasPrefix(line, "ENV_ENC_PASSWORD=") {
				val := strings.TrimSpace(strings.TrimPrefix(line, "ENV_ENC_PASSWORD="))
				if len(val) >= 2 && ((val[0] == '"' && val[len(val)-1] == '"') || (val[0] == '\'' && val[len(val)-1] == '\'')) {
					val = val[1 : len(val)-1]
				}
				if val != "" {
					return val
				}
			}
		}
	}
	return ""
}

// LoadIntoEnv decrypts <envPath>.enc (using ENV_ENC_PASSWORD from env or
// ~/.secretbashrc) and populates unset process env vars (godotenv semantics).
// Returns (true, nil) when loaded from .env.enc, (false, nil) when .env.enc is absent.
func LoadIntoEnv(envPath string) (bool, error) {
	encPath := envPath + ".enc"
	data, err := os.ReadFile(encPath)
	if err != nil {
		if os.IsNotExist(err) {
			return false, nil
		}
		return false, err
	}
	pw := resolvePassword()
	if pw == "" {
		return false, fmt.Errorf("%s exists but ENV_ENC_PASSWORD is not set", encPath)
	}
	plain, err := DecryptBytes(data, pw)
	if err != nil {
		return false, fmt.Errorf("decrypt %s: %w", encPath, err)
	}
	loaded := 0
	for _, raw := range strings.Split(string(plain), "\n") {
		line := strings.TrimSpace(raw)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		if strings.HasPrefix(line, "export ") {
			line = strings.TrimSpace(strings.TrimPrefix(line, "export "))
		}
		k, v, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		k = strings.TrimSpace(k)
		v = strings.TrimSpace(v)
		if len(v) >= 2 && ((v[0] == '"' && v[len(v)-1] == '"') || (v[0] == '\'' && v[len(v)-1] == '\'')) {
			v = v[1 : len(v)-1]
		}
		if k != "" && os.Getenv(k) == "" {
			_ = os.Setenv(k, v)
			loaded++
		}
	}
	log.Printf("envenc: loaded %d vars from %s", loaded, encPath)
	return true, nil
}
