import { and, desc, eq, inArray, or } from 'drizzle-orm';
import {
  asistencias, calificaciones, carreras, componentesEvaluacion, cursos, cursosProgramados, documentos,
  historialAcademico, horariosCursoProgramado, horariosTallerProgramado,
  inscripcionesTaller, matriculaCursosProgramados, matriculasCarrera, periodosAcademicos,
  planCursos, talleresProgramados,
} from '../../db/schema/index.js';
import type { Database } from '../../infrastructure/database/client.js';
import { notFound } from '../../shared/errors.js';
import {
  buildPartialGrades, enrollmentGrantsContent, pickUpcomingAssessments, summarizeStudentAttendance,
} from './summary.js';

type StudentCourseRow = {
  matriculaCursoId: string;
  cursoProgramadoId: string;
  cursoCodigo: string;
  cursoNombre: string;
  ciclo: number;
  carreraId: string;
  carreraNombre: string;
  periodoId: string;
  periodoNombre: string;
  periodoEstado: string;
  estado: string;
};

export function requireStudentCourse<T extends StudentCourseRow>(course: T | undefined): T {
  if (!course) throw notFound('Curso no encontrado');
  return course;
}

export async function getStudentPortalData(db: Database, personaId: string) {
  const courseRows = await db.select({
    matriculaCursoId: matriculaCursosProgramados.id,
    cursoProgramadoId: cursosProgramados.id,
    cursoCodigo: cursos.codigo,
    cursoNombre: cursos.nombre,
    ciclo: planCursos.ciclo,
    carreraId: carreras.id,
    carreraNombre: carreras.nombre,
    periodoId: periodosAcademicos.id,
    periodoNombre: periodosAcademicos.nombre,
    periodoEstado: periodosAcademicos.estado,
    estado: matriculaCursosProgramados.estado,
  }).from(matriculaCursosProgramados)
    .innerJoin(matriculasCarrera, eq(matriculasCarrera.id, matriculaCursosProgramados.matriculaCarreraId))
    .innerJoin(cursosProgramados, eq(cursosProgramados.id, matriculaCursosProgramados.cursoProgramadoId))
    .innerJoin(planCursos, eq(planCursos.id, cursosProgramados.planCursoId))
    .innerJoin(cursos, eq(cursos.id, planCursos.cursoId))
    .innerJoin(carreras, eq(carreras.id, matriculasCarrera.carreraId))
    .innerJoin(periodosAcademicos, eq(periodosAcademicos.id, cursosProgramados.periodoAcademicoId))
    .where(eq(matriculasCarrera.personaId, personaId))
    .orderBy(desc(periodosAcademicos.fechaInicio), planCursos.ciclo, planCursos.orden);

  const courseIds = courseRows.map((row) => row.cursoProgramadoId);
  // Materiales solo de los cursos que está llevando o ya terminó (no de retiros o anulaciones).
  const contentCourseIds = courseRows.filter((row) => enrollmentGrantsContent(row.estado)).map((row) => row.cursoProgramadoId);
  const [schedules, assessments, history, attendance, workshops, documentRows] = await Promise.all([
    courseIds.length ? db.select().from(horariosCursoProgramado)
      .where(inArray(horariosCursoProgramado.cursoProgramadoId, courseIds)) : [],
    courseIds.length ? db.select().from(componentesEvaluacion)
      .where(inArray(componentesEvaluacion.cursoProgramadoId, courseIds))
      .orderBy(componentesEvaluacion.fechaProgramada, componentesEvaluacion.orden) : [],
    db.select({
      id: historialAcademico.id, cursoCodigo: cursos.codigo, cursoNombre: cursos.nombre,
      periodoNombre: periodosAcademicos.nombre, notaFinal: historialAcademico.notaFinal,
      letra: historialAcademico.letra, resultado: historialAcademico.resultado,
      escalaCodigo: historialAcademico.escalaCodigo,
    }).from(historialAcademico)
      .innerJoin(planCursos, eq(planCursos.id, historialAcademico.planCursoId))
      .innerJoin(cursos, eq(cursos.id, planCursos.cursoId))
      .innerJoin(periodosAcademicos, eq(periodosAcademicos.id, historialAcademico.periodoAcademicoId))
      .where(eq(historialAcademico.personaId, personaId))
      .orderBy(desc(periodosAcademicos.fechaInicio), planCursos.ciclo),
    courseRows.length ? db.select({
      id: asistencias.id, matriculaCursoId: asistencias.matriculaCursoProgramadoId,
      cursoProgramadoId: asistencias.cursoProgramadoId, fecha: asistencias.fecha,
      estado: asistencias.estadoAsistencia,
    }).from(asistencias).where(inArray(asistencias.matriculaCursoProgramadoId, courseRows.map((row) => row.matriculaCursoId)))
      .orderBy(desc(asistencias.fecha)) : [],
    db.select({
      id: inscripcionesTaller.id, tallerProgramadoId: talleresProgramados.id,
      nombre: inscripcionesTaller.snapshotTallerNombre, estado: inscripcionesTaller.estado,
      fechaInicio: talleresProgramados.fechaInicio, fechaFin: talleresProgramados.fechaFin,
      modalidad: talleresProgramados.modalidad, ubicacion: talleresProgramados.ubicacion,
    }).from(inscripcionesTaller)
      .innerJoin(talleresProgramados, eq(talleresProgramados.id, inscripcionesTaller.tallerProgramadoId))
      .where(eq(inscripcionesTaller.personaId, personaId)),
    db.select({
      id: documentos.id, nombreOriginal: documentos.nombreOriginal, mimeType: documentos.mimeType,
      tamanoBytes: documentos.tamanoBytes, tipo: documentos.tipo, ambito: documentos.ambito,
      cursoProgramadoId: documentos.cursoProgramadoId, createdAt: documentos.createdAt,
    }).from(documentos).where(and(
      eq(documentos.estado, 'activo'),
      // Institucionales: solo los publicados en «Documentos del club», que son los que el alumno puede descargar.
      or(and(eq(documentos.ambito, 'INSTITUCION'), eq(documentos.publicadoBiblioteca, true)), contentCourseIds.length
        ? inArray(documentos.cursoProgramadoId, contentCourseIds) : eq(documentos.id, '00000000-0000-0000-0000-000000000000')),
    )).orderBy(desc(documentos.createdAt)),
  ]);

  const workshopIds = workshops.map((row) => row.tallerProgramadoId);
  const workshopSchedules = workshopIds.length ? await db.select().from(horariosTallerProgramado)
    .where(inArray(horariosTallerProgramado.tallerProgramadoId, workshopIds)) : [];
  const currentCourses = courseRows.filter((row) => row.periodoEstado === 'activo' && row.estado === 'activo');

  return {
    inicio: {
      cursosActivos: currentCourses.length,
      proximasEvaluaciones: pickUpcomingAssessments(assessments, currentCourses, new Date()),
      cursos: currentCourses.slice(0, 5),
    },
    cursos: courseRows.map((course) => ({
      ...course,
      horarios: schedules.filter((item) => item.cursoProgramadoId === course.cursoProgramadoId),
      asistencia: summarizeStudentAttendance(attendance.filter((item) => item.matriculaCursoId === course.matriculaCursoId)),
    })),
    notas: history,
    horario: schedules,
    historial: history,
    asistencia: attendance,
    talleres: workshops.map((workshop) => ({
      ...workshop,
      horarios: workshopSchedules.filter((item) => item.tallerProgramadoId === workshop.tallerProgramadoId),
    })),
    documentos: documentRows,
  };
}

export async function getStudentCourseData(db: Database, personaId: string, courseId: string) {
  const [courseRow] = await db.select({
    matriculaCursoId: matriculaCursosProgramados.id,
    cursoProgramadoId: cursosProgramados.id,
    cursoCodigo: cursos.codigo,
    cursoNombre: cursos.nombre,
    ciclo: planCursos.ciclo,
    carreraId: carreras.id,
    carreraNombre: carreras.nombre,
    periodoId: periodosAcademicos.id,
    periodoNombre: periodosAcademicos.nombre,
    periodoEstado: periodosAcademicos.estado,
    estado: matriculaCursosProgramados.estado,
  }).from(matriculaCursosProgramados)
    .innerJoin(matriculasCarrera, eq(matriculasCarrera.id, matriculaCursosProgramados.matriculaCarreraId))
    .innerJoin(cursosProgramados, eq(cursosProgramados.id, matriculaCursosProgramados.cursoProgramadoId))
    .innerJoin(planCursos, eq(planCursos.id, cursosProgramados.planCursoId))
    .innerJoin(cursos, eq(cursos.id, planCursos.cursoId))
    .innerJoin(carreras, eq(carreras.id, matriculasCarrera.carreraId))
    .innerJoin(periodosAcademicos, eq(periodosAcademicos.id, cursosProgramados.periodoAcademicoId))
    .where(and(
      eq(matriculasCarrera.personaId, personaId),
      eq(cursosProgramados.id, courseId),
    ));

  const course = requireStudentCourse(courseRow);
  const [schedules, assessments, attendance, documentRows, finalResults, grades] = await Promise.all([
    db.select().from(horariosCursoProgramado)
      .where(eq(horariosCursoProgramado.cursoProgramadoId, courseId)),
    db.select({
      id: componentesEvaluacion.id,
      nombre: componentesEvaluacion.nombre,
      porcentaje: componentesEvaluacion.porcentaje,
      orden: componentesEvaluacion.orden,
      tipo: componentesEvaluacion.tipo,
      fechaProgramada: componentesEvaluacion.fechaProgramada,
      fechaLimite: componentesEvaluacion.fechaLimite,
      estado: componentesEvaluacion.estado,
    }).from(componentesEvaluacion)
      .where(eq(componentesEvaluacion.cursoProgramadoId, courseId))
      .orderBy(componentesEvaluacion.orden),
    db.select({
      id: asistencias.id,
      fecha: asistencias.fecha,
      estado: asistencias.estadoAsistencia,
    }).from(asistencias)
      .where(and(
        eq(asistencias.matriculaCursoProgramadoId, course.matriculaCursoId),
        eq(asistencias.cursoProgramadoId, courseId),
      ))
      .orderBy(desc(asistencias.fecha)),
    db.select({
      id: documentos.id,
      nombreOriginal: documentos.nombreOriginal,
      mimeType: documentos.mimeType,
      tamanoBytes: documentos.tamanoBytes,
      tipo: documentos.tipo,
      ambito: documentos.ambito,
      createdAt: documentos.createdAt,
    }).from(documentos)
      // Los institucionales viven en «Documentos del club»; aquí solo los materiales de este curso.
      .where(and(
        eq(documentos.estado, 'activo'),
        eq(documentos.ambito, 'CURSO_PROGRAMADO'),
        eq(documentos.cursoProgramadoId, courseId),
      ))
      .orderBy(desc(documentos.createdAt)),
    db.select({
      id: historialAcademico.id,
      notaFinal: historialAcademico.notaFinal,
      letra: historialAcademico.letra,
      resultado: historialAcademico.resultado,
      escalaCodigo: historialAcademico.escalaCodigo,
    }).from(historialAcademico)
      .where(and(
        eq(historialAcademico.personaId, personaId),
        eq(historialAcademico.cursoProgramadoId, courseId),
      )),
    db.select({ componenteEvaluacionId: calificaciones.componenteEvaluacionId, nota: calificaciones.nota })
      .from(calificaciones)
      .where(eq(calificaciones.matriculaCursoProgramadoId, course.matriculaCursoId)),
  ]);
  const partial = buildPartialGrades(assessments, grades);

  return {
    course: { ...course, horarios: schedules },
    assessments: partial.evaluaciones,
    partialAverage: partial.promedioParcial,
    attendance,
    attendanceSummary: summarizeStudentAttendance(attendance),
    documents: enrollmentGrantsContent(course.estado) ? documentRows : [],
    finalResult: finalResults[0] ?? null,
  };
}
