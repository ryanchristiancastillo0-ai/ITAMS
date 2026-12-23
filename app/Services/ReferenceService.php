<?php
declare(strict_types=1);

namespace Itams\Services;

use Itams\Contracts\AuthorizerInterface;
use Itams\Contracts\CategoryRepositoryInterface;
use Itams\Contracts\DepartmentRepositoryInterface;
use Itams\Contracts\EmployeeRepositoryInterface;
use Itams\Contracts\LocationRepositoryInterface;
use Itams\Contracts\ProductRepositoryInterface;
use Itams\Contracts\SupplierRepositoryInterface;

/**
 * One read-only snapshot of the reference data (departments, locations, employees, catalog). Pages that have not moved to their own
 * API yet read these lists from the browser store; the snapshot keeps that store showing the same records as the database.
 */
final class ReferenceService
{
    public function __construct(
        private readonly DepartmentRepositoryInterface $departments,
        private readonly LocationRepositoryInterface $locations,
        private readonly EmployeeRepositoryInterface $employees,
        private readonly CategoryRepositoryInterface $categories,
        private readonly SupplierRepositoryInterface $suppliers,
        private readonly ProductRepositoryInterface $products,
        private readonly AuthorizerInterface $auth,
    ) {
    }

    /** @return array<string,list<array<string,mixed>>> */
    public function snapshot(): array
    {
        $directory = $this->auth->can('employees.directory.view');
        $me = $this->auth->userId();
        $employees = [];
        foreach ($this->employees->snapshot() as $e) {
            if ($directory) {
                $employees[] = $e;
            } elseif ($e['id'] === $me) {
                $employees[] = $e;
            } else {
                $employees[] = ['email' => ''] + $e; // names stay visible for item holders; e-mail addresses do not
            }
        }
        return [
            'departments' => $this->departments->snapshot(), 'locations' => $this->locations->snapshot(), 'employees' => $employees,
            'categories' => $this->categories->snapshot(), 'suppliers' => $this->suppliers->snapshot(), 'products' => $this->products->snapshot(),
        ];
    }
}
