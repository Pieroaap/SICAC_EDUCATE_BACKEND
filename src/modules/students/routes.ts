import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { benefitPercentageSchema } from './benefit.js';
import { authorize } from '../../infrastructure/http/authorize.js';
import { importStudents, listStudents, updateStudentProfile } from './service.js';

const managers = ['ADMINISTRADOR_SISTEMA', 'DIRECTOR_ACADEMICO', 'GESTOR_ACADEMICO'];
const security = [{ bearerAuth: [] }];

export async function registerStudentRoutes(app: FastifyInstance): Promise<void> {
  app.get('/alumnos', {
    preHandler: [app.authenticate, authorize(...managers)],
    schema: {
      tags: ['Alumnos'],
      summary: 'Listar alumnos en formato consolidado',
      security,
      querystring: {
        type: 'object',
        properties: {
          search: { type: 'string', maxLength: 100 },
          estado: {
            type: 'string',
            enum: ['activo', 'en_pausa', 'retirado', 'sin_contestar', 'graduado'],
          },
          estadoPersona: { type: 'string', enum: ['activo', 'inactivo'] },
          page: { type: 'integer', minimum: 1, default: 1 },
          pageSize: { type: 'integer', minimum: 1, maximum: 20, default: 20 },
        },
      },
      response: {
        200: {
          type: 'object',
          required: ['data', 'pagination'],
          properties: {
            data: {
              type: 'array',
              items: {
                type: 'object',
                required: [
                  'id', 'apellidos', 'nombres', 'dni', 'estado', 'estadoPersona',
                  'anioIngreso', 'periodoIngreso', 'beneficio', 'tipoBeneficio',
                  'tieneAcceso', 'carrera', 'plan',
                ],
                properties: {
                  id: { type: 'string', format: 'uuid' },
                  apellidos: { type: 'string' },
                  nombres: { type: 'string' },
                  telefono: { type: ['string', 'null'] },
                  dni: { type: 'string' },
                  estado: {
                    type: 'string',
                    enum: ['activo', 'en_pausa', 'retirado', 'sin_contestar', 'graduado'],
                  },
                  estadoPersona: { type: 'string', enum: ['activo', 'inactivo'] },
                  anioIngreso: { type: 'integer' },
                  periodoIngreso: { type: 'string' },
                  beneficio: {
                    type: 'string',
                    enum: ['becado', 'credito', 'becado_credito', 'normal'],
                  },
                  tipoBeneficio: {
                    type: 'string',
                    enum: ['regular', 'media_beca', 'tercio_beca', 'especial', 'beca_completa'],
                  },
                  tieneAcceso: { type: 'boolean' },
                  porcentajeBeneficio: { type: ['number', 'null'], minimum: 0, maximum: 100 },
                  carrera: { type: ['string', 'null'] },
                  plan: { type: ['string', 'null'] },
                },
              },
            },
            pagination: {
              type: 'object',
              required: ['page', 'pageSize', 'total', 'totalPages'],
              properties: {
                page: { type: 'integer' },
                pageSize: { type: 'integer' },
                total: { type: 'integer' },
                totalPages: { type: 'integer' },
              },
            },
          },
        },
      },
    },
  }, async (request) => {
    const query = z.object({
      search: z.string().trim().max(100).optional(),
      estado: z.enum([
        'activo', 'en_pausa', 'retirado', 'sin_contestar', 'graduado',
      ]).optional(),
      estadoPersona: z.enum(['activo', 'inactivo']).optional(),
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(20).default(20),
    }).parse(request.query);
    return listStudents(app.db, query);
  });

  app.patch('/alumnos/:personaId', {
    preHandler: [app.authenticate, authorize(...managers)],
    schema: {
      tags: ['Alumnos'],
      summary: 'Actualizar estado o beneficio de un alumno',
      security,
      params: {
        type: 'object', required: ['personaId'],
        properties: { personaId: { type: 'string', format: 'uuid' } },
      },
      body: {
        type: 'object',
        properties: {
          estado: {
            type: 'string',
            enum: ['activo', 'en_pausa', 'retirado', 'sin_contestar', 'graduado'],
          },
          beneficio: {
            type: 'string',
            enum: ['becado', 'credito', 'becado_credito', 'normal'],
          },
          tipoBeneficio: {
            type: 'string',
            enum: ['regular', 'media_beca', 'tercio_beca', 'especial', 'beca_completa'],
          },
          condicionMedica: { type: ['string', 'null'], maxLength: 1000 },
          porcentajeBeneficio: { type: ['number', 'null'], minimum: 0, maximum: 100, multipleOf: 0.01 },
        },
      },
    },
  }, async (request) => {
    const params = z.object({ personaId: z.string().uuid() }).parse(request.params);
    const body = z.object({
      estado: z.enum(['activo', 'en_pausa', 'retirado', 'sin_contestar', 'graduado']).optional(),
      beneficio: z.enum(['becado', 'credito', 'becado_credito', 'normal']).optional(),
      tipoBeneficio: z.enum(['regular', 'media_beca', 'tercio_beca', 'especial', 'beca_completa']).optional(),
      condicionMedica: z.string().trim().max(1000).nullable().optional(),
      porcentajeBeneficio: benefitPercentageSchema,
    }).refine((value) => Object.keys(value).length > 0, 'Debe indicar al menos un campo').parse(request.body);
    return updateStudentProfile(app.db, params.personaId, body, request.auth!.personaId);
  });

  app.post('/importaciones/alumnos', {
    preHandler: [app.authenticate, authorize('ADMINISTRADOR_SISTEMA')],
    schema: {
      tags: ['Importaciones'],
      summary: 'Validar o importar alumnos por lotes',
      description: 'Con dryRun=true no escribe datos. Si una fila es inválida, no se aplica el lote.',
      security,
      body: {
        type: 'object',
        required: ['dryRun', 'rows'],
        properties: {
          dryRun: { type: 'boolean', default: true },
          rows: {
            type: 'array', minItems: 1, maxItems: 1000,
            items: {
              type: 'object',
              required: [
                'apellidos', 'nombres', 'dni', 'estado', 'anioIngreso',
                'periodoIngreso', 'beneficio', 'tipoBeneficio',
              ],
              properties: {
                apellidos: { type: 'string' },
                nombres: { type: 'string' },
                telefono: { type: 'string' },
                dni: { type: 'string' },
                estado: { type: 'string' },
                anioIngreso: { type: 'integer' },
                periodoIngreso: { type: 'string' },
                beneficio: { type: 'string' },
                tipoBeneficio: { type: 'string' },
              },
            },
          },
        },
      },
    },
  }, async (request) => {
    const row = z.object({
      apellidos: z.string(), nombres: z.string(), telefono: z.string().optional(),
      dni: z.string(), estado: z.string(), anioIngreso: z.number().int(),
      periodoIngreso: z.string(), beneficio: z.string(), tipoBeneficio: z.string(),
    });
    const body = z.object({
      dryRun: z.boolean().default(true),
      rows: z.array(row).min(1).max(1000),
    }).parse(request.body);
    return importStudents(app.db, body.rows, request.auth!.personaId, body.dryRun);
  });
}
