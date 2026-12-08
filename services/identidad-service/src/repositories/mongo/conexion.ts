import mongoose, { type Connection } from 'mongoose';
import type { Repositorios } from '../contratos';
import { crearModelos, validadores } from './modelos';
import { RolRepositoryMongo, UsuarioRepositoryMongo } from './repositorios';

export interface ConexionMongo {
  conexion: Connection;
  repositorios: Repositorios;
  estado: () => 'up' | 'down';
}

/** Conecta a Atlas, aplica los validadores $jsonSchema y crea los índices (incluido el único de email). */
export async function conectarMongo(uri: string, dbName: string): Promise<ConexionMongo> {
  const conexion = await mongoose.createConnection(uri, { dbName, serverSelectionTimeoutMS: 10_000 }).asPromise();
  const db = conexion.db;
  if (!db) throw new Error('No se obtuvo la base de datos de MongoDB');

  for (const [coleccion, validator] of Object.entries(validadores)) {
    const existe = (await db.listCollections({ name: coleccion }, { nameOnly: true }).toArray()).length > 0;
    if (!existe) {
      await db.createCollection(coleccion, { validator, validationLevel: 'strict', validationAction: 'error' });
      continue;
    }
    try {
      await db.command({ collMod: coleccion, validator, validationLevel: 'strict', validationAction: 'error' });
    } catch (error) {
      // collMod requiere el rol dbAdmin; si el usuario de Atlas no lo tiene, se conserva el validador existente.
      console.warn(`No se pudo actualizar el validador de ${coleccion}: ${(error as Error).message}`);
    }
  }

  const modelos = crearModelos(conexion);
  await modelos.Rol.createIndexes();
  await modelos.Usuario.createIndexes();

  return {
    conexion,
    repositorios: {
      roles: new RolRepositoryMongo(modelos.Rol),
      usuarios: new UsuarioRepositoryMongo(modelos.Usuario),
    },
    estado: () => (conexion.readyState === 1 ? 'up' : 'down'),
  };
}
