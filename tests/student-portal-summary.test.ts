import { describe, expect, it } from 'vitest';
import {
  buildPartialGrades, enrollmentGrantsContent, pickUpcomingAssessments, summarizeStudentAttendance,
} from '../src/modules/student-portal/summary.js';

describe('resumen de asistencia del alumno', () => {
  it('cuenta tardanzas y justificadas como asistencia en el porcentaje', () => {
    const summary = summarizeStudentAttendance([
      { estado: 'presente' }, { estado: 'presente' }, { estado: 'tardanza' }, { estado: 'justificada' }, { estado: 'falta' },
    ]);
    expect(summary).toMatchObject({ registradas: 5, presentes: 2, tardanzas: 1, justificadas: 1, faltas: 1, porcentaje: 80 });
  });

  it('usa los mismos umbrales de riesgo y retiro que el docente', () => {
    expect(summarizeStudentAttendance([{ estado: 'falta' }, { estado: 'falta' }])).toMatchObject({ enRiesgo: true, alcanzaRetiro: false });
    expect(summarizeStudentAttendance(Array.from({ length: 3 }, () => ({ estado: 'falta' })))).toMatchObject({ alcanzaRetiro: true });
    expect(summarizeStudentAttendance(Array.from({ length: 6 }, () => ({ estado: 'tardanza' }))))
      .toMatchObject({ faltasEquivalentes: 2, enRiesgo: true });
  });

  it('no inventa un porcentaje sin registros', () => {
    expect(summarizeStudentAttendance([]).porcentaje).toBeNull();
  });
});

describe('notas parciales del alumno', () => {
  const components = [
    { id: 'p1', porcentaje: '30.00' },
    { id: 'p2', porcentaje: '30.00' },
    { id: 'p3', porcentaje: '40.00' },
  ];

  it('muestra cada nota con su letra y promedia solo lo evaluado', () => {
    const result = buildPartialGrades(components, [
      { componenteEvaluacionId: 'p1', nota: '16.00' },
      { componenteEvaluacionId: 'p2', nota: '12.00' },
    ]);
    expect(result.evaluaciones.map((item) => [item.id, item.nota, item.letra])).toEqual([
      ['p1', 16, 'A'], ['p2', 12, 'C'], ['p3', null, null],
    ]);
    expect(result.promedioParcial).toEqual({ nota: 14, letra: 'B', descripcion: 'Aprobado', pesoEvaluado: 60 });
  });

  it('no muestra promedio si aún no hay notas', () => {
    expect(buildPartialGrades(components, []).promedioParcial).toBeNull();
  });
});

describe('agenda del alumno', () => {
  const now = new Date('2026-12-02T12:00:00Z');
  const courses = [{ cursoProgramadoId: 'c1', cursoNombre: 'Actuación I' }];

  it('descarta evaluaciones pasadas, cerradas o de cursos que no lleva antes de limitar', () => {
    const viejas = Array.from({ length: 6 }, (_, i) => ({
      id: `v${i}`, cursoProgramadoId: 'c1', fechaProgramada: `2026-10-0${i + 1}T18:00:00Z`, estado: 'programada',
    }));
    const result = pickUpcomingAssessments([
      ...viejas,
      { id: 'cerrada', cursoProgramadoId: 'c1', fechaProgramada: '2026-12-10T18:00:00Z', estado: 'cerrada' },
      { id: 'ajena', cursoProgramadoId: 'c9', fechaProgramada: '2026-12-05T18:00:00Z', estado: 'programada' },
      { id: 'final', cursoProgramadoId: 'c1', fechaProgramada: '2026-12-14T18:00:00Z', estado: 'programada' },
      { id: 'parcial', cursoProgramadoId: 'c1', fechaProgramada: '2026-12-07T18:00:00Z', estado: 'en_curso' },
    ], courses, now);
    expect(result.map((item) => [item.id, item.cursoNombre])).toEqual([['parcial', 'Actuación I'], ['final', 'Actuación I']]);
  });
});

describe('acceso al contenido del curso', () => {
  it('solo mientras cursa o ya terminó', () => {
    expect(['activo', 'completado', 'retirado', 'anulado'].map(enrollmentGrantsContent)).toEqual([true, true, false, false]);
  });
});
