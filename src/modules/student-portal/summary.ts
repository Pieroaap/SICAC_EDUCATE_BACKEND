import { calculateAttendanceRisk } from '../attendance/constants.js';
import { classifyGrade, roundGrade } from '../evaluation/constants.js';

type AttendanceMark = { estado: 'presente' | 'tardanza' | 'falta' | 'justificada' | string };

/** Acumulado de asistencia del alumno en un curso, con el mismo cálculo de riesgo que usa el docente. */
export function summarizeStudentAttendance(marks: AttendanceMark[]) {
  const count = (estado: string) => marks.filter((mark) => mark.estado === estado).length;
  const presentes = count('presente');
  const tardanzas = count('tardanza');
  const faltas = count('falta');
  const justificadas = count('justificada');
  const risk = calculateAttendanceRisk(faltas, tardanzas);
  return {
    registradas: marks.length,
    presentes,
    tardanzas,
    faltas,
    justificadas,
    faltasEquivalentes: risk.equivalentAbsences,
    enRiesgo: risk.alert,
    alcanzaRetiro: risk.withdrawn,
    // Asistió (aunque tarde o con justificación) sobre el total de clases registradas.
    porcentaje: marks.length ? Math.round(((presentes + tardanzas + justificadas) / marks.length) * 100) : null,
  };
}

type Component = { id: string; porcentaje: string | number };
type Grade = { componenteEvaluacionId: string; nota: string | number };

/** Notas parciales por evaluación y un promedio no oficial sobre el peso ya evaluado. */
export function buildPartialGrades<T extends Component>(components: T[], grades: Grade[]) {
  const byComponent = new Map(grades.map((grade) => [grade.componenteEvaluacionId, Number(grade.nota)]));
  const evaluaciones = components.map((component) => {
    const nota = byComponent.get(component.id);
    return { ...component, nota: nota ?? null, letra: nota === undefined ? null : classifyGrade(nota).code };
  });
  const evaluadas = evaluaciones.filter((item) => item.nota !== null);
  const pesoEvaluado = evaluadas.reduce((total, item) => total + Number(item.porcentaje), 0);
  if (!evaluadas.length || pesoEvaluado <= 0) return { evaluaciones, promedioParcial: null };
  const promedio = roundGrade(evaluadas.reduce((total, item) => total + item.nota! * Number(item.porcentaje), 0) / pesoEvaluado);
  const clasificacion = classifyGrade(promedio);
  return {
    evaluaciones,
    promedioParcial: {
      nota: promedio,
      letra: clasificacion.code,
      descripcion: clasificacion.description,
      pesoEvaluado: roundGrade(pesoEvaluado),
    },
  };
}

type Assessment = { cursoProgramadoId: string; fechaProgramada: Date | string | null; estado: string };

/** Próximas evaluaciones de los cursos en marcha: futuras, no cerradas y en orden de fecha. */
export function pickUpcomingAssessments<T extends Assessment>(
  assessments: T[],
  activeCourses: Array<{ cursoProgramadoId: string; cursoNombre: string }>,
  now: Date,
  limit = 5,
) {
  const names = new Map(activeCourses.map((course) => [course.cursoProgramadoId, course.cursoNombre]));
  return assessments
    .filter((item) => item.fechaProgramada && names.has(item.cursoProgramadoId) && item.estado !== 'cerrada'
      && new Date(item.fechaProgramada).getTime() >= now.getTime())
    .sort((a, b) => new Date(a.fechaProgramada!).getTime() - new Date(b.fechaProgramada!).getTime())
    .slice(0, limit)
    .map((item) => ({ ...item, cursoNombre: names.get(item.cursoProgramadoId)! }));
}

/** El alumno conserva acceso al contenido del curso si está cursándolo o ya lo terminó. */
export const enrollmentGrantsContent = (estado: string) => estado === 'activo' || estado === 'completado';
