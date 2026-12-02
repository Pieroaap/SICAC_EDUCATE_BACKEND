import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { registerStudentRoutes } from '../src/modules/students/routes.js';
import { registerPeopleRoutes } from '../src/modules/identity/people/routes.js';
import { registerErrorHandler } from '../src/infrastructure/http/error-handler.js';
import { updateStudentProfile } from '../src/modules/students/service.js';
import { createPersonWithoutAccess } from '../src/modules/identity/people/service.js';

vi.mock('../src/modules/students/service.js', async (original) => ({
  ...await original<typeof import('../src/modules/students/service.js')>(),
  updateStudentProfile: vi.fn(async () => ({})),
}));
vi.mock('../src/modules/identity/people/service.js', async (original) => ({
  ...await original<typeof import('../src/modules/identity/people/service.js')>(),
  createPersonWithoutAccess: vi.fn(async () => ({})),
}));
const id = '00000000-0000-4000-8000-000000000001';
async function appFor(role = 'GESTOR_ACADEMICO') {
  const app = Fastify();
  registerErrorHandler(app);
  app.decorate('authenticate', async (request: { auth?: unknown }) => {
    request.auth = { personaId: id, roles: [role], mustChangePassword: false };
  });
  await registerStudentRoutes(app);
  await registerPeopleRoutes(app);
  return app;
}
describe('porcentaje en contratos existentes', () => {
  it('conserva el decimal al crear un alumno con crédito', async () => {
    const app = await appFor();
    try {
      const payload = { tipoDocumento: 'dni', numeroDocumento: '01234567', nombres: 'Prueba', apellidoPaterno: 'Prueba',
        initialRole: 'ALUMNO', initialRegistration: { carreraId: id, periodoInicioId: id },
        alumnoPerfil: { estado: 'activo', anioIngreso: 2026, periodoIngreso: '2026-I', beneficio: 'credito', tipoBeneficio: 'regular', porcentajeBeneficio: 27.35 } };
      const response = await app.inject({ method: 'POST', url: '/personas', payload });
      expect(response.statusCode).toBe(201);
      expect(createPersonWithoutAccess).toHaveBeenCalledWith(undefined, expect.objectContaining({ createdBy: id, alumnoPerfil: expect.objectContaining({ porcentajeBeneficio: 27.35 }) }));
    } finally { await app.close(); }
  });
  it.each([25.55, 0, 100, null])('acepta %s al editar', async (porcentajeBeneficio) => {
    const app = await appFor();
    try {
      expect((await app.inject({ method: 'PATCH', url: `/alumnos/${id}`, payload: { beneficio: 'becado', porcentajeBeneficio } })).statusCode).toBe(200);
      expect(updateStudentProfile).toHaveBeenLastCalledWith(undefined, id, { beneficio: 'becado', porcentajeBeneficio }, id);
    } finally { await app.close(); }
  });
  it.each([-1, 101, 33.333])('rechaza %s en backend', async (porcentajeBeneficio) => {
    const app = await appFor();
    try { expect((await app.inject({ method: 'PATCH', url: `/alumnos/${id}`, payload: { porcentajeBeneficio } })).statusCode).toBe(400); }
    finally { await app.close(); }
  });
  it('mantiene los permisos de edición', async () => {
    const app = await appFor('ALUMNO');
    try { expect((await app.inject({ method: 'PATCH', url: `/alumnos/${id}`, payload: { porcentajeBeneficio: 100 } })).statusCode).toBe(403); }
    finally { await app.close(); }
  });
});
