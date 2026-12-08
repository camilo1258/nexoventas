import bcrypt from 'bcryptjs';

/** Abstracción del algoritmo de hash para poder bajar el costo en pruebas. */
export interface Hasher {
  hash(texto: string): Promise<string>;
  comparar(texto: string, hash: string): Promise<boolean>;
}

export class BcryptHasher implements Hasher {
  constructor(private readonly rondas: number) {}

  hash(texto: string): Promise<string> {
    return bcrypt.hash(texto, this.rondas);
  }

  comparar(texto: string, hash: string): Promise<boolean> {
    return bcrypt.compare(texto, hash);
  }
}
