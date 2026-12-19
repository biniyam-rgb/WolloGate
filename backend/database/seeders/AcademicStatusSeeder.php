<?php

namespace Database\Seeders;

use App\Models\AcademicStatus;
use Illuminate\Database\Seeder;

class AcademicStatusSeeder extends Seeder
{
    /**
     * Seed the default academic statuses from Section 4.4.
     */
    public function run(): void
    {
        $statuses = [
            [
                'code' => 'active',
                'name' => 'Active',
                'allows_campus_entry' => true,
                'description' => 'Currently enrolled student eligible for campus entry.',
            ],
            [
                'code' => 'suspended',
                'name' => 'Suspended',
                'allows_campus_entry' => false,
                'description' => 'Academically or disciplinarily suspended; campus entry denied.',
            ],
            [
                'code' => 'withdrawn',
                'name' => 'Withdrawn',
                'allows_campus_entry' => false,
                'description' => 'Withdrawn student; campus entry denied.',
            ],
            [
                'code' => 'graduated',
                'name' => 'Graduated',
                'allows_campus_entry' => false,
                'description' => 'Graduated student; ordinary student entry denied.',
            ],
            [
                'code' => 'pending_verification',
                'name' => 'Pending Verification',
                'allows_campus_entry' => false,
                'description' => 'Record awaiting official confirmation; requires manual verification.',
            ],
        ];

        foreach ($statuses as $status) {
            AcademicStatus::updateOrCreate(
                ['code' => $status['code']],
                [
                    'name' => $status['name'],
                    'allows_campus_entry' => $status['allows_campus_entry'],
                    'description' => $status['description'],
                    'is_active' => true,
                ]
            );
        }
    }
}
