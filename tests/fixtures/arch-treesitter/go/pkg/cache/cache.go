package cache

import (
	"fmt"
	u "example.com/fixture/util"
	_ "example.com/fixture/side"
	. "example.com/fixture/dot"
	"example.com/fixture/pkg/cache/internal/store"
)

const Limit = 10

var internal = 1

type Cache struct {
	Size   int
	hidden string
}

type Store interface {
	Get(key string) string
}

func New(size int) *Cache {
	helper()
	return &Cache{Size: size}
}

func (c *Cache) Get(key string) string {
	local := fmt.Sprintf("%s", key)
	value := u.Helper()
	return local + value + helper() + store.Name()
}

func helper() string {
	return "cache"
}
