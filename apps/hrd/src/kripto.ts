import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";

/**
 * Enkripsi AES-256-GCM untuk data pribadi. Isi: versi (1 byte) | iv (12) | tag (16) | sandi.
 * `konteks` (tabel dan pemilik baris) ikut disahkan, jadi isi satu baris tidak dapat dipindahkan ke baris lain.
 */
export class Kunci {
  private readonly enkripsi: Buffer;
  private readonly rantai: Buffer;
  constructor(induk: Buffer) {
    if (induk.length !== 32) throw new Error("Kunci data harus 32 byte (base64). Buat dengan: openssl rand -base64 32");
    const turunan = (guna: string) => Buffer.from(hkdfSync("sha256", induk, "", guna, 32));
    this.enkripsi = turunan("hrd/enkripsi/v1");
    this.rantai = turunan("hrd/audit/v1");
  }
  tutup(isi: string | Uint8Array, konteks: string): Buffer {
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", this.enkripsi, iv).setAAD(Buffer.from(konteks));
    const sandi = Buffer.concat([c.update(isi), c.final()]);
    return Buffer.concat([Buffer.from([1]), iv, c.getAuthTag(), sandi]);
  }
  buka(data: Uint8Array, konteks: string): Buffer {
    const b = Buffer.from(data);
    if (b.length < 29 || b[0] !== 1) throw new Error(`Data terenkripsi tidak dikenali (${konteks})`);
    const d = createDecipheriv("aes-256-gcm", this.enkripsi, b.subarray(1, 13), { authTagLength: 16 }).setAAD(Buffer.from(konteks)).setAuthTag(b.subarray(13, 29));
    return Buffer.concat([d.update(b.subarray(29)), d.final()]);
  }
  segel(isi: string): string { return createHmac("sha256", this.rantai).update(isi).digest("base64url"); }
}
