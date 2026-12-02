import { describe, expect, it } from 'vitest';
import { calculateAttendanceRisk } from '../src/modules/attendance/constants.js';
import { buildAttendanceSummary, listClassDates } from '../src/modules/attendance/service.js';

describe('calculateAttendanceRisk', () => {
  it('convierte tres tardanzas en una falta equivalente', () => {
    expect(calculateAttendanceRisk(1, 3).equivalentAbsences).toBe(2);
  });

  it('alerta antes del retiro', () => {
    expect(calculateAttendanceRisk(2, 0)).toMatchObject({ alert: true, withdrawn: false });
    expect(calculateAttendanceRisk(0, 6)).toMatchObject({ alert: true, withdrawn: false });
  });

  it('retira al alcanzar cualquier umbral', () => {
    expect(calculateAttendanceRisk(3, 0).withdrawn).toBe(true);
    expect(calculateAttendanceRisk(0, 9).withdrawn).toBe(true);
    expect(calculateAttendanceRisk(2, 3).withdrawn).toBe(true);
  });
});

describe('listClassDates', () => {
  it('lista solo los días del horario dentro del periodo', () => {
    // 2026-03-02 es lunes.
    expect(listClassDates('2026-03-01', '2026-03-12', ['lunes', 'jueves']))
      .toEqual(['2026-03-02', '2026-03-05', '2026-03-09', '2026-03-12']);
  });

  it('incluye los extremos del periodo y devuelve vacío sin horario', () => {
    expect(listClassDates('2026-03-02', '2026-03-02', ['lunes'])).toEqual(['2026-03-02']);
    expect(listClassDates('2026-03-01', '2026-03-31', [])).toEqual([]);
  });
});

describe('buildAttendanceSummary', () => {
  const students = [
    { enrollmentId: 'a', withdrawalId: null },
    { enrollmentId: 'b', withdrawalId: null },
  ];

  it('agrupa marcas por alumno y fecha y calcula el riesgo', () => {
    const result = buildAttendanceSummary(students, [
      { enrollmentId: 'a', fecha: '2026-03-02', estado: 'falta' },
      { enrollmentId: 'a', fecha: '2026-03-05', estado: 'falta' },
      { enrollmentId: 'b', fecha: '2026-03-02', estado: 'presente' },
    ], ['2026-03-02', '2026-03-05', '2026-03-09']);
    expect(result.students[0]).toMatchObject({
      marks: { '2026-03-02': 'falta', '2026-03-05': 'falta' },
      summary: { absences: 2, alert: true, withdrawn: false },
    });
    expect(result.students[1]?.marks).toEqual({ '2026-03-02': 'presente' });
    expect(result.dates).toEqual([
      { fecha: '2026-03-02', programada: true, registros: 2 },
      { fecha: '2026-03-05', programada: true, registros: 1 },
      { fecha: '2026-03-09', programada: true, registros: 0 },
    ]);
  });

  it('conserva fechas registradas fuera del horario', () => {
    const result = buildAttendanceSummary(students, [
      { enrollmentId: 'a', fecha: '2026-03-04', estado: 'presente' },
    ], ['2026-03-02']);
    expect(result.dates.map((date) => [date.fecha, date.programada]))
      .toEqual([['2026-03-02', true], ['2026-03-04', false]]);
  });
});
