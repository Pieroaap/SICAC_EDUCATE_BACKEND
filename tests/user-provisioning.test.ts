import { describe, expect, it } from 'vitest';
import { AppError } from '../src/shared/errors.js';
import { personasRoles, usuariosAuth } from '../src/db/schema/identity.js';
import {
  pickAvailableUsername,
  provisionAccessForPerson,
  resolveProvisionAccessRoles,
} from '../src/modules/identity/users/service.js';
import { loginWithDocument } from '../src/modules/identity/auth/service.js';

describe('usuario único al dar acceso', () => {
  it('usa el usuario base si está libre y agrega un número si ya existe', () => {
    expect(pickAvailableUsername('maga12', [])).toBe('maga12');
    expect(pickAvailableUsername('maga12', ['maga12'])).toBe('maga122');
    expect(pickAvailableUsername('maga12', ['maga12', 'maga122', 'maga123'])).toBe('maga124');
  });
});

describe('inicio de sesión cuando cambió el correo', () => {
  const account = {
    email: 'nuevo@correo.pe', documentType: 'dni', documentNumber: '72000030', estado: 'activo',
    mustChangePassword: false, authUserId: 'auth-1',
  };
  const db = {
    select: () => {
      const query = { from: () => query, innerJoin: () => query, where: () => query, limit: async () => [account] };
      return query;
    },
  };
  const session = { access_token: 'a', refresh_token: 'r', expires_at: 1 };

  it('reintenta con el correo guardado en la cuenta y entra', async () => {
    const intentos: string[] = [];
    const supabase = {
      auth: {
        signInWithPassword: async ({ email }: { email: string }) => {
          intentos.push(email);
          return email === 'dni.72000030@auth.sicac.local'
            ? { data: { session, user: { email } }, error: null }
            : { data: { session: null, user: null }, error: new Error('Invalid login credentials') };
        },
      },
    };
    const result = await loginWithDocument(db as never, supabase as never, '72000030', 'secreta1',
      async () => 'dni.72000030@auth.sicac.local');
    expect(intentos).toEqual(['nuevo@correo.pe', 'dni.72000030@auth.sicac.local']);
    expect(result.accessToken).toBe('a');
  });

  it('sigue rechazando una contraseña incorrecta', async () => {
    const supabase = {
      auth: { signInWithPassword: async () => ({ data: { session: null, user: null }, error: new Error('Invalid') }) },
    };
    await expect(loginWithDocument(db as never, supabase as never, '72000030', 'mala123',
      async () => 'dni.72000030@auth.sicac.local')).rejects.toMatchObject({ statusCode: 401 });
  });
});

function expectDomainError(action: () => void, statusCode: number) {
  expect(action).toThrow(AppError);
  try {
    action();
  } catch (error) {
    expect((error as AppError).statusCode).toBe(statusCode);
  }
}

describe('habilitación de acceso para personas existentes', () => {
  it('reutiliza el rol activo solicitado sin crear otra asignación', () => {
    expect(resolveProvisionAccessRoles(['ALUMNO'], 'ALUMNO')).toEqual({
      effectiveRoles: ['ALUMNO'],
      roleToAssign: null,
    });
  });

  it('reutiliza todos los roles activos cuando el cliente omite el rol', () => {
    expect(resolveProvisionAccessRoles(['PROFESOR', 'GESTOR_ACADEMICO'])).toEqual({
      effectiveRoles: ['PROFESOR', 'GESTOR_ACADEMICO'],
      roleToAssign: null,
    });
  });

  it('exige un rol inicial cuando la persona no tiene roles activos', () => {
    expectDomainError(() => resolveProvisionAccessRoles([]), 400);
  });

  it('crea el rol inicial únicamente cuando no existen roles activos', () => {
    expect(resolveProvisionAccessRoles([], 'PROFESOR')).toEqual({
      effectiveRoles: ['PROFESOR'],
      roleToAssign: 'PROFESOR',
    });
  });

  it('rechaza usar la habilitación de acceso para agregar un rol diferente', () => {
    expectDomainError(
      () => resolveProvisionAccessRoles(['ALUMNO'], 'PROFESOR'),
      409,
    );
  });

  it('crea solamente usuarios_auth cuando el rol solicitado ya está activo', async () => {
    const selections = [
      [{
        id: 'person-1',
        tipoDocumento: 'dni',
        numeroDocumento: '12345678',
        nombres: 'Ana',
        apellidoPaterno: 'Rojas',
        correo: null,
      }],
      [],
      [{ code: 'ALUMNO' }],
    ];
    const select = () => {
      const result = selections.shift() ?? [];
      const query = {
        from: () => query,
        innerJoin: () => query,
        where: () => query,
        limit: async () => result,
        then: <Result>(resolve: (value: unknown) => Result) => Promise.resolve(result).then(resolve),
      };
      return query;
    };
    let accountInserts = 0;
    let roleInserts = 0;
    const database = {
      select,
      transaction: async (work: (tx: unknown) => Promise<unknown>) => work(database),
      insert: (table: unknown) => {
        if (table === usuariosAuth) accountInserts += 1;
        if (table === personasRoles) roleInserts += 1;
        return {
          values: () => ({
            returning: async () => [{ id: 'account-1' }],
          }),
        };
      },
    };
    const supabase = {
      auth: {
        admin: {
          createUser: async () => ({ data: { user: { id: 'auth-user-1' } }, error: null }),
          deleteUser: async () => ({ error: null }),
        },
      },
    };

    const result = await provisionAccessForPerson(database as never, supabase as never, {
      personaId: 'person-1',
      role: 'ALUMNO',
      actorId: 'admin-1',
    });

    expect(accountInserts).toBe(1);
    expect(roleInserts).toBe(0);
    expect(result).toMatchObject({ roles: ['ALUMNO'], roleAssigned: false });
  });
});
