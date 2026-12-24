<?php

namespace App\Services;

use App\Models\Computer;
use App\Models\ComputerMovement;
use App\Models\DataReconciliationLog;
use App\Models\Student;
use App\Models\StudentVerification;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

class StudentDeletionService
{
    public function getDeletionBlocker(Student $student): ?string
    {
        if (Computer::where('student_id', $student->id)->exists()) {
            return "Cannot delete {$student->student_number} because they have registered computer record(s). Change their academic status instead to preserve history.";
        }

        if (ComputerMovement::where('student_id', $student->id)->exists()) {
            return "Cannot delete {$student->student_number} because they have computer exit/return movement logs. Change their academic status instead to preserve audit history.";
        }

        if (StudentVerification::where('student_id', $student->id)->exists()) {
            return "Cannot delete {$student->student_number} because they have campus entry verification logs. Change their academic status instead to preserve audit history.";
        }

        $hasReconciliation = DataReconciliationLog::query()
            ->where('temporary_student_id', $student->id)
            ->orWhere('official_student_id', $student->id)
            ->exists();

        if ($hasReconciliation) {
            return "Cannot delete {$student->student_number} because they are referenced in data reconciliation history.";
        }

        return null;
    }

    /**
     * Safely delete a student only if no operational/audit logs depend on them.
     *
     * @return array{deleted: bool, reason: ?string}
     */
    public function deleteIfUnused(Student $student, User $actor, Request $request): array
    {
        $blocker = $this->getDeletionBlocker($student);
        if ($blocker !== null) {
            return ['deleted' => false, 'reason' => $blocker];
        }

        $photoToCleanup = $student->photo_path;
        $snapshot = [
            'student_id' => $student->id,
            'student_number' => $student->student_number,
            'full_name' => $student->full_name,
            'data_source' => $student->data_source,
        ];

        DB::transaction(function () use ($student, $actor, $request, $snapshot): void {
            $student->statusHistory()->delete();
            $student->delete();

            AuditLogger::log(
                action: 'student.deleted',
                request: $request,
                userId: $actor->id,
                oldValues: $snapshot,
            );
        });

        if (
            $photoToCleanup &&
            str_starts_with($photoToCleanup, 'photos/students/') &&
            ! Student::where('photo_path', $photoToCleanup)->exists() &&
            Storage::disk('local')->exists($photoToCleanup)
        ) {
            Storage::disk('local')->delete($photoToCleanup);
        }

        return ['deleted' => true, 'reason' => null];
    }
}
