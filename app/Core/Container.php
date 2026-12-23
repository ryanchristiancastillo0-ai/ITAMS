<?php
declare(strict_types=1);

namespace Itams\Core;

use Closure;
use InvalidArgumentException;
use ReflectionClass;
use ReflectionNamedType;

/**
 * Tiny dependency-injection container (no library). It exists so that classes ask for INTERFACES in their constructors
 * and exactly one place (app/bootstrap.php) decides which implementation to give them (Dependency Inversion).
 * Concrete classes with only resolvable constructor parameters are built automatically (autowiring).
 */
final class Container
{
    /** @var array<string,Closure(self):mixed> */
    private array $factories = [];
    /** @var array<string,mixed> */
    private array $shared = [];

    /** Bind an interface (or any id) to a factory. Built on first use, then reused. */
    public function singleton(string $id, Closure $factory): void
    {
        $this->factories[$id] = $factory;
        unset($this->shared[$id]);
    }

    /** Bind an interface to a concrete class name. */
    public function bind(string $interface, string $concrete): void
    {
        $this->singleton($interface, fn (self $c): mixed => $c->get($concrete));
    }

    /** Put a ready-made object in the container (used for the PDO connection and in tests). */
    public function instance(string $id, mixed $value): void
    {
        $this->shared[$id] = $value;
    }

    /**
     * @template T of object
     * @param class-string<T>|string $id
     * @return T|mixed
     */
    public function get(string $id): mixed
    {
        if (array_key_exists($id, $this->shared)) {
            return $this->shared[$id];
        }
        if (isset($this->factories[$id])) {
            return $this->shared[$id] = ($this->factories[$id])($this);
        }
        if (!class_exists($id)) {
            throw new InvalidArgumentException("Nothing is bound for '$id'. Add a binding in app/bootstrap.php.");
        }
        return $this->shared[$id] = $this->build($id);
    }

    private function build(string $class): object
    {
        $ref = new ReflectionClass($class);
        if (!$ref->isInstantiable()) {
            throw new InvalidArgumentException("$class cannot be created; bind it in app/bootstrap.php.");
        }
        $ctor = $ref->getConstructor();
        if ($ctor === null) {
            return new $class();
        }
        $args = [];
        foreach ($ctor->getParameters() as $p) {
            $type = $p->getType();
            if ($type instanceof ReflectionNamedType && !$type->isBuiltin()) {
                $args[] = $this->get($type->getName());
            } elseif ($p->isDefaultValueAvailable()) {
                $args[] = $p->getDefaultValue();
            } else {
                throw new InvalidArgumentException("Cannot resolve parameter \${$p->getName()} of $class.");
            }
        }
        return $ref->newInstanceArgs($args);
    }
}
