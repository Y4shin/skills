package main

import "example.com/fixture/pkg/cache"

func main() {
	c := cache.New(1)
	value := c.Get("k")
	_ = value
}
